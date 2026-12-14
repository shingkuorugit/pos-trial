// ─────────────────────────────────────────────────────────────────────────────
// Client-facing booking emails (confirmation / request received / rescheduled /
// cancelled) as both plain text and HTML. Pure: no I/O, so the public booking
// API (booking.mjs) and the staff reschedule endpoint (staffNotify.mjs) build
// exactly the same email.
//
// The HTML is email-client safe: tables + inline styles only, every value
// escaped, and links limited to http(s) URLs.
//
// Salon details come from app_settings (Admin → Settings → Client Confirmation
// Emails → Set up): salon_address (shown, links to the map) and salon_maps_url
// (the salon's Google Maps link). Directions = Google Maps directions to the
// address, which opens the Maps app on a phone.
// ─────────────────────────────────────────────────────────────────────────────
import { formatTime, fromMinutes, formatDateLabel } from '../../client/src/utils/schedule.mjs'
import { richToEmailHtml, richToText, richIsEmpty } from '../../client/src/utils/richText.mjs'
import { brandPalette, normalizeHex } from '../../client/src/utils/branding.mjs'

const HEADINGS = {
  confirmed: 'Appointment Confirmed',
  pending: 'Booking Request Received',
  rescheduled: 'Appointment Rescheduled',
  cancelled: 'Appointment Cancelled',
  cancelled_salon: 'Appointment Cancelled',
  declined: 'Booking Request Declined',
}
const INTROS = {
  confirmed: 'Your booking is confirmed. We look forward to seeing you!',
  pending: 'We received your booking request and will confirm it shortly.',
  rescheduled: 'Your booking has been rescheduled. Updated details below.',
  cancelled: 'Your appointment has been cancelled as requested.',
  cancelled_salon: 'Your appointment has been cancelled by the salon. If you have any questions or would like to book another time, please get in touch with us.',
  declined: "Unfortunately we can't accept your booking request for this time. Please choose another time or get in touch with us.",
}
const SUBJECTS = {
  confirmed: 'Booking confirmed',
  pending: 'Booking request received',
  rescheduled: 'Booking rescheduled',
  cancelled: 'Booking cancelled',
  cancelled_salon: 'Booking cancelled',
  declined: 'Booking request declined',
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
/** Only plain http(s) links ever go into an email. */
export function safeUrl(u) {
  const s = String(u ?? '').trim()
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : ''
}

/**
 * The address the client used to book, e.g. https://book.nailgallery859.ca —
 * from Vercel's Host header (it only ever carries a domain attached to this
 * project), never the caller-controlled Origin. PUBLIC_SITE_URL overrides.
 */
export function siteBaseUrl(req) {
  const fixed = safeUrl(process.env.PUBLIC_SITE_URL)
  if (fixed) return fixed.replace(/\/+$/, '')
  const h = req?.headers ?? {}
  const host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim().toLowerCase()
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return ''
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  return `${local ? 'http' : 'https'}://${host}`
}

/** Address → its map link + a directions link, from the owner's settings. */
export function salonLinks({ address, mapsUrl }) {
  const addr = String(address ?? '').trim()
  const map = safeUrl(mapsUrl) || (addr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}` : '')
  const directions = addr ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}` : map
  return { address: addr, mapUrl: map, directionsUrl: directions }
}

function timeRange(summary) {
  if (summary?.start == null) return ''
  return `${formatTime(fromMinutes(summary.start))}${summary.end != null ? ` – ${formatTime(fromMinutes(summary.end))}` : ''}`
}

function dateLabel(date) {
  if (!date) return ''
  try { return formatDateLabel(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) } catch { return date }
}

const money = n => `$${(Number(n) || 0).toFixed(2)}`
const pct = r => `${+(Number(r || 0) * 100).toFixed(3)}%`

/**
 * @param kind      'confirmed' | 'pending' | 'rescheduled' | 'cancelled' (by the client)
 *                  | 'cancelled_salon' | 'declined' (by staff)
 * @param summary   summarize() result (cancelled: date/start are enough)
 * @param appt      appointments row (customer_name, booking_code)
 * @param salon     { name, address, mapsUrl, extraHtml, logoUrl, websiteUrl, websiteLabel }
 *                  extraHtml = owner's
 *                  "More info" box (client_email_extra), sanitized here
 * @param baseUrl   siteBaseUrl(req) — '' leaves out the Manage booking button
 * @returns { subject, text, html }
 */
export function buildClientEmail({ kind, summary, appt, salon, baseUrl = '', claim = null }) {
  const first = String(appt?.customer_name ?? '').trim().split(/\s+/)[0] || ''
  const weekday = (() => { try { return summary?.date ? formatDateLabel(summary.date, { weekday: 'long' }) : '' } catch { return '' } })()
  const friendly = weekday ? `See you ${weekday}${first ? `, ${first}` : ''}!` : ''
  const heading = (kind === 'confirmed' || kind === 'rescheduled') && friendly ? friendly
    : kind === 'pending' ? `Request received${first ? `, ${first}` : ''}`
      : (HEADINGS[kind] ?? HEADINGS.confirmed)
  const salonName = salon?.name || 'Nail Salon'
  // Booking and request emails open with a plain thank-you
  const intro = kind === 'confirmed' ? `Thanks for booking with ${salonName}! Your appointment is confirmed.`
    : kind === 'pending' ? `Thanks for booking with ${salonName}! We'll confirm your request shortly.`
    : kind === 'rescheduled' ? 'Your appointment has moved. Here are the new details.'
    : (INTROS[kind] ?? '')
  const name = appt?.customer_name || 'there'
  const code = summary?.code ?? appt?.booking_code ?? ''
  const when = [dateLabel(summary?.date), timeRange(summary)].filter(Boolean).join(' · ')
  const shortWhen = (() => { try { return [summary?.date ? formatDateLabel(summary.date, { weekday: 'long', month: 'short', day: 'numeric' }) : '', timeRange(summary)].filter(Boolean).join(' · ') } catch { return when } })()
  const links = salonLinks(salon ?? {})
  const live = !['cancelled', 'cancelled_salon', 'declined'].includes(kind)
  const manageUrl = live && baseUrl && code ? `${baseUrl}/book/manage?code=${encodeURIComponent(code)}` : ''
  // "Add to calendar": a one-event .ics served by the booking API (GET ?ics=<manage token>)
  // "Claim my credits" -> /book/claim (same proof as creating an account after booking: manage token + booking ID)
  const claimUrl = live && claim?.credits > 0 && baseUrl && code && /^[a-f0-9]{32,128}$/i.test(String(appt?.manage_token ?? ''))
    ? `${baseUrl}/book/claim?t=${appt.manage_token}&code=${encodeURIComponent(code)}` : ''
  const icsUrl = live && baseUrl && /^[a-f0-9]{32,128}$/i.test(String(appt?.manage_token ?? '')) ? `${baseUrl}/api/booking?ics=${appt.manage_token}` : ''
  const extra = live && !richIsEmpty(salon?.extraHtml) ? salon.extraHtml : ''
  const logoUrl = safeUrl(salon?.logoUrl)
  const websiteUrl = safeUrl(salon?.websiteUrl)
  const websiteLabel = String(salon?.websiteLabel ?? '').trim() || (websiteUrl ? websiteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '') : '')
  const showTax = live && summary && Number(summary.taxAmount) > 0
  const services = live ? (summary?.guests ?? []).flatMap(g => g.services.map(s => ({ ...s, guest: (summary.guests.length > 1 ? g.name : '') }))) : []

  // ── Plain text (fallback for clients that don't show HTML) ──
  const text = [
    heading,
    '',
    intro,
    '',
    when && `When: ${when}`,
    ...(services.length ? ['', 'Services:', ...services.map(s => `  - ${s.guest ? `${s.guest}: ` : ''}${s.name}${s.flexible ? '' : ` with ${s.tech}`} (${money(s.price)})`)] : []),
    showTax && `\nSubtotal: ${money(summary.subtotal)}`,
    showTax && `Tax (${pct(summary.taxRate)}): ${money(summary.taxAmount)}`,
    live && summary && `${showTax ? '' : '\n'}Total: ${money(summary.total)}`,
    code && `Booking ID: ${code}`,
    links.address && `\nWhere: ${links.address}${links.mapUrl ? `\nMap: ${links.mapUrl}` : ''}`,
    live && links.directionsUrl && `Directions: ${links.directionsUrl}`,
    extra && `
${richToText(extra)}`,
    icsUrl && `\nAdd to calendar: ${icsUrl}`,
    manageUrl && `${icsUrl ? '' : '\n'}Manage your booking: ${manageUrl}`,
    claimUrl && `\nYour credits are waiting: earn +${claim.credits} with this visit (added when you pay, based on your final bill). Create your free account to keep track of them: ${claimUrl}${claim.goalText ? `\n${claim.goalText}` : ''}`,
    live && salon?.phone && `\nRunning late? Call us at ${String(salon.phone).replace(/^1 /, "")} and we'll hold your spot if we can.`,
    '',
    `— ${salonName}`,
    websiteUrl && `${websiteLabel}: ${websiteUrl}`,
  ].filter(x => typeof x === 'string').join('\n').replace(/\n{3,}/g, '\n\n')

  // ── HTML (phone-first, same look as the booking confirmation page) ──
  const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
  const SERIF = "font-family:Georgia,'Times New Roman',serif"
  const pal = (() => { const h = normalizeHex(salon?.brandColor); return h ? brandPalette(h)?.shades : null })()
  const accent = pal?.[700] || '#be185d'
  const deep = pal?.[800] || '#831843'
  const soft = pal?.[100] || '#fce7f3'
  const card = inner => `
    <tr><td style="padding:0 0 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:18px">
        <tr><td style="padding:22px 20px">${inner}</td></tr>
      </table>
    </td></tr>`
  const P = (txt, style = '') => `<p style="${F};margin:0;font-size:15px;line-height:1.45;color:#1f2937;${style}">${txt}</p>`

  const tint = pal?.[50] || '#fdf2f8'
  const BADGE = { confirmed: "&#10003; You're booked", pending: 'Waiting for the salon to confirm', rescheduled: 'Rescheduled', cancelled: 'Cancelled', cancelled_salon: 'Cancelled', declined: 'Declined' }
  const guestsList = live ? (summary?.guests ?? []) : []
  const totalMin = summary?.start != null && summary?.end != null ? summary.end - summary.start : 0
  const headLine = [summary?.start != null ? formatTime(fromMinutes(summary.start)) : '', totalMin > 0 ? `${totalMin} min` : '', guestsList.length > 1 ? `${guestsList.length} guests` : ''].filter(Boolean).join(' · ')
  const shortDate = (() => { try { return summary?.date ? formatDateLabel(summary.date, { weekday: 'short', month: 'short', day: 'numeric' }) : '' } catch { return summary?.date ?? '' } })()
  const scheduleHtml = guestsList.map((g, gi) => {
    const first = g.services[0]
    const dur = (g.services[g.services.length - 1]?.end ?? first?.start) - (first?.start ?? 0)
    const techs = [...new Set(g.services.filter(x => !x.flexible).map(x => x.tech))]
    const who = techs.length ? `with ${techs.map(esc).join(' &amp; ')}` : g.services.some(x => x.flexible) ? 'with any available professional' : ''
    const rows = g.services.map(s => `<tr><td style="${F};padding:1px 0;font-size:15px;color:#111827">${esc(s.name)}</td><td align="right" style="${F};padding:1px 0 1px 8px;font-size:15px;color:#111827;white-space:nowrap">${Number(s.price) > 0 ? esc(money(s.price)) : 'TBD'}</td></tr>`).join('')
    return `
        <tr><td style="padding:${gi ? '14px' : '0'} 0 0">
          ${gi ? '<div style="border-top:1px solid #f3f4f6;margin:0 0 14px"></div>' : ''}
          ${guestsList.length > 1 ? `<p style="${F};margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${pal?.[700] || deep}">${esc(g.name)}</p>` : ''}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td valign="top" width="80" style="width:80px"><p style="${F};margin:0;font-size:15px;font-weight:700;color:#111827">${first ? esc(formatTime(fromMinutes(first.start))) : ''}</p>${dur > 0 ? `<p style="${F};margin:0;font-size:13px;color:#6b7280">${dur} min</p>` : ''}</td>
            <td valign="top"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>${who ? `<p style="${F};margin:2px 0 0;font-size:13px;color:#6b7280">${who}</p>` : ''}</td>
          </tr></table>
        </td></tr>`
  }).join('')
  const totalHtml = live && summary ? `
        <tr><td style="padding:16px 0 0">
          <div style="border-top:1px solid #f3f4f6;padding-top:14px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
              <td style="${F};font-size:18px;font-weight:700;color:#111827">Total</td>
              <td align="right" style="${F};font-size:18px;font-weight:700;color:#111827">${esc(money(summary.total))}</td>
            </tr></table>
            <p style="${F};margin:2px 0 0;font-size:13px;color:#6b7280">${showTax ? `${esc(money(summary.subtotal))} + ${esc(money(summary.taxAmount))} tax · ` : ''}pay at the salon</p>
          </div>
        </td></tr>` : ''
  const btn = (href, label, filled) => `<a href="${esc(href)}" style="display:block;${F};font-size:14px;font-weight:700;text-align:center;text-decoration:none;padding:14px 4px;border-radius:16px;${filled ? `background:${deep};color:#ffffff;border:1px solid ${deep}` : `background:#ffffff;color:${deep};border:1px solid #e5e7eb`}">${esc(label)}</a>`
  const btns = [icsUrl && btn(icsUrl, 'Add to calendar', true), live && links.directionsUrl && btn(links.directionsUrl, 'Directions', false), manageUrl && btn(manageUrl, 'Manage', false)].filter(Boolean)
  const buttonsHtml = btns.length ? `
        <tr><td style="padding:16px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:0 -3px;width:calc(100% + 6px)"><tr>
          ${btns.map(b => `<td width="${Math.floor(100 / btns.length)}%" valign="top">${b}</td>`).join('')}
        </tr></table></td></tr>` : ''
  const cutoff = Number(salon?.cutoffHours)
  const smallPrint = live && summary && Number.isFinite(cutoff) && cutoff > 0
    ? `<tr><td style="padding:12px 0 0"><p style="${F};margin:0;font-size:13px;color:#6b7280">Free to cancel or reschedule up to ${cutoff} hour${cutoff === 1 ? '' : 's'} before.</p></td></tr>` : ''
  const idStrip = code && live ? `
      <tr><td style="background:${tint};padding:12px 20px;border-radius:0 0 18px 18px">
        <span style="${F};font-size:14px;color:#4b5563">Booking ID </span><span style="font-family:Menlo,Consolas,monospace;font-size:15px;font-weight:700;letter-spacing:.08em;color:#111827">${esc(code)}</span>
      </td></tr>` : ''

  // Same look as the booking confirmation page: heading + intro, then ONE card (brand header, schedule, total, buttons, ID strip)
  const mainCard = `
    <tr><td style="padding:4px 4px 14px">
      <h1 style="${SERIF};margin:0 0 6px;font-size:30px;line-height:1.15;font-weight:700;color:#111827">${esc(heading)}</h1>
      ${intro ? P(esc(intro), 'color:#4b5563') : ''}
    </td></tr>
    <tr><td style="padding:0 0 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:18px">
        <tr><td style="background:${deep};border-radius:18px ${live ? '18px 0 0' : '18px 18px'};padding:20px">
          <p style="${F};margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${soft}">${esc(salonName)}</p>
          <span style="display:inline-block;${F};background:rgba(255,255,255,.18);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:5px 12px;border-radius:999px">${BADGE[kind] ?? BADGE.confirmed}</span>
          ${shortDate ? `<p style="${SERIF};margin:12px 0 0;font-size:32px;line-height:1.1;font-weight:700;color:#ffffff">${esc(shortDate)}</p>` : ''}
          ${headLine ? `<p style="${F};margin:6px 0 0;font-size:17px;font-weight:700;color:#ffffff">${esc(headLine)}</p>` : ''}
        </td></tr>
        ${live ? `<tr><td style="padding:18px 20px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${scheduleHtml}${totalHtml}${buttonsHtml}${smallPrint}</table></td></tr>` : ''}
        ${idStrip}
      </table>
    </td></tr>`

  // Claim card: brand header + short pitch, white body with the button (same look as the save card on the confirmation page)
  const claimCard = claimUrl ? `
    <tr><td style="padding:0 0 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:18px;border:2px solid ${deep}">
        <tr><td style="background:${deep};border-radius:15px 15px 0 0;padding:20px">
          <p style="${F};margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${soft}">Don't leave credits behind</p>
          <p style="${SERIF};margin:0 0 8px;font-size:28px;line-height:1.1;font-weight:700;color:#ffffff">Claim ${esc(claim.credits)} credit${claim.credits === 1 ? '' : 's'}</p>
          <p style="${F};margin:0;font-size:14px;line-height:1.45;color:#ffffff">Create a free account to claim your credits, manage your bookings and unlock future rewards. Credits are added when you pay, based on your final bill. Your booking is already saved: all you add is a password.</p>
        </td></tr>
        <tr><td style="padding:18px 20px">
          <a href="${esc(claimUrl)}" style="display:block;${F};font-size:16px;font-weight:700;text-align:center;text-decoration:none;padding:15px 8px;border-radius:12px;background:#111827;color:#ffffff">Claim my credits</a>
          ${claim.goalText ? `<p style="${F};margin:12px 0 0;font-size:13px;color:#6b7280;text-align:center">${esc(claim.goalText)}</p>` : ''}
        </td></tr>
      </table>
    </td></tr>` : ''

  const phone = String(salon?.phone ?? '').trim().replace(/^1 /, '')
  const telHref = phone.replace(/[^\d+]/g, '')
  const lateCard = live && phone ? card(`
      ${P('<strong>Before your visit</strong>')}
      ${P(`Running late? Call us at <a href="tel:${esc(telHref)}" style="color:${accent};font-weight:700;text-decoration:none">${esc(phone)}</a> and we'll hold your spot if we can.`, 'margin-top:6px')}`) : ''

  const extraCard = extra ? card(`<div style="${F};font-size:15px;line-height:1.5;color:#374151">${richToEmailHtml(extra, `${F};font-size:15px;line-height:1.5;color:#374151`)}</div>`) : ''

  // Footer: the logo IS the website link when there's a logo; otherwise the owner's link text is shown.
  const logoImg = logoUrl ? `<img src="${esc(logoUrl)}" alt="${esc(salonName)}" width="140" style="display:block;margin:0 auto;max-width:140px;max-height:80px;width:auto;height:auto;border:0">` : ''
  const logoHtml = logoImg
    ? `<div style="margin:0 0 12px">${websiteUrl ? `<a href="${esc(websiteUrl)}" style="display:inline-block;text-decoration:none">${logoImg}</a>` : logoImg}</div>`
    : ''

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f1eef2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1eef2">
<tr><td align="center" style="padding:20px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
    ${mainCard}
    ${claimCard}
    ${extraCard}
    ${lateCard}
    <tr><td align="center" style="padding:12px 12px 24px">
      ${logoHtml}
      <p style="${F};margin:0;font-size:13px;line-height:1.5;color:#6b7280">${esc([salonName, links.address].filter(Boolean).join(' · '))}</p>
      ${websiteUrl && !logoUrl ? `<p style="${F};margin:4px 0 0;font-size:13px"><a href="${esc(websiteUrl)}" style="color:${accent};text-decoration:underline">${esc(websiteLabel)}</a></p>` : ''}
      <p style="${F};margin:4px 0 0;font-size:13px;color:#6b7280">You're getting this because you booked an appointment.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`

  return { subject: `${SUBJECTS[kind] ?? SUBJECTS.confirmed} — ${salonName}`, text, html }
}
