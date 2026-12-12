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
import { pointsBar, pointsMessage, rewardText } from '../../client/src/utils/pointsBar.mjs'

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

  const visitLines = live ? (summary?.guests ?? []).map(g => {
    const techs = [...new Set(g.services.filter(x => !x.flexible).map(x => x.tech))]
    const anyone = g.services.some(x => x.flexible)
    const who = techs.length ? `, with ${techs.join(' & ')}` : anyone ? ', with any available professional' : ''
    return P(`${summary.guests.length > 1 ? `<span style="color:${accent};font-weight:700">${esc(g.name)}:</span> ` : ''}${esc(g.services.map(x => x.name).join(' + '))}${esc(who)}`, 'margin-top:4px')
  }).join('') : ''
  const whereHtml = links.address
    ? P(`${esc(links.address)}${live && links.directionsUrl ? ` · <a href="${esc(links.directionsUrl)}" style="color:${accent};font-weight:700;text-decoration:underline">Directions</a>` : ''}`, 'margin-top:4px;color:#4b5563')
    : ''
  const idBox = code ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background:#f3f4f6;border-radius:12px">
        <tr>
          <td style="${F};padding:14px 16px;font-size:14px;color:#6b7280">Booking ID</td>
          <td align="right" style="padding:14px 16px;font-family:Menlo,Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:.08em;color:#111827">${esc(code)}</td>
        </tr>
      </table>` : ''
  const pill = (href, label, dark) => `<a href="${esc(href)}" style="display:block;${F};font-size:15px;font-weight:700;text-align:center;text-decoration:none;padding:14px 8px;border-radius:999px;${dark ? 'background:#111827;color:#ffffff;border:1px solid #111827' : 'background:#ffffff;color:#111827;border:1px solid #d1d5db'}">${esc(label)}</a>`
  const btns = [icsUrl && pill(icsUrl, 'Add to calendar', true), manageUrl && pill(manageUrl, 'Manage booking', !icsUrl)].filter(Boolean)
  const buttonsHtml = btns.length ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px"><tr>
        ${btns.map((b, i) => `<td width="${btns.length === 2 ? '50%' : '100%'}" style="padding:0 ${i === 0 && btns.length === 2 ? '5px' : '0'} 0 ${i === 1 ? '5px' : '0'}">${b}</td>`).join('')}
      </tr></table>` : ''
  const cutoff = Number(salon?.cutoffHours)
  const smallPrint = live && summary ? P(
    `Total ${esc(money(summary.total))}${showTax ? ' incl. tax' : ''}, paid at the salon.${Number.isFinite(cutoff) && cutoff > 0 ? ` Free to cancel or reschedule up to ${cutoff} hour${cutoff === 1 ? '' : 's'} before.` : ''}`,
    'margin-top:14px;font-size:13px;color:#6b7280') : ''

  const mainCard = card(`
      <p style="${F};margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${accent}">${esc(salonName)}${kind === 'rescheduled' ? ' · Rescheduled' : ''}</p>
      <h1 style="${SERIF};margin:0 0 14px;font-size:30px;line-height:1.15;font-weight:700;color:#111827">${esc(heading)}</h1>
      ${intro ? P(esc(intro), 'margin-bottom:12px;color:#4b5563') : ''}
      ${shortWhen ? P(`<strong>${esc(shortWhen)}</strong>`) : ''}
      ${visitLines}
      ${whereHtml}
      ${idBox}
      ${buttonsHtml}
      ${smallPrint}`)

  // Progress to the reward goal: striped = this visit's credits (the client has no account yet, so nothing earned).
  // Stripes need CSS gradients; mail apps without them show the lighter solid colour.
  const bar = claimUrl && claim.goal > 0 ? pointsBar({ pending: claim.credits, goal: claim.goal }) : null
  const barHtml = bar ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;border-radius:999px;background:rgba(255,255,255,.2)">
            <tr>
              <td width="${Math.max(2, Math.round(bar.pendingPct))}%" height="12" style="height:12px;line-height:12px;font-size:0;border-radius:999px;background-color:rgba(255,255,255,.6);background-image:repeating-linear-gradient(-45deg,rgba(255,255,255,.95) 0 3px,rgba(255,255,255,.4) 3px 6px)">&nbsp;</td>
              ${bar.pendingPct < 99.5 ? '<td height="12" style="height:12px;line-height:12px;font-size:0">&nbsp;</td>' : ''}
            </tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px"><tr>
            <td style="${F};font-size:12px;color:${soft}">0</td>
            <td style="${F};font-size:12px;color:${soft};text-align:right">${esc(bar.goal)}${rewardText(bar.goal, claim.value) ? ` · ${esc(rewardText(bar.goal, claim.value))}` : ''}</td>
          </tr></table>
          <p style="${F};margin:0 0 18px;font-size:14px;line-height:1.45;color:#ffffff;background:rgba(255,255,255,.1);border-radius:14px;padding:10px 14px">${esc(pointsMessage({ pending: claim.credits, goal: claim.goal, value: claim.value, when: 'this visit' }))}</p>` : ''

  const claimCard = claimUrl ? `
    <tr><td style="padding:0 0 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${deep};border-radius:18px">
        <tr><td style="padding:24px 20px">
          <p style="${F};margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${soft}">Your credits are waiting</p>
          <p style="${SERIF};margin:0 0 12px;font-size:40px;line-height:1.1;font-weight:700;color:#ffffff">+${esc(claim.credits)} credit${claim.credits === 1 ? '' : 's'}</p>${barHtml}
          <p style="${F};margin:0 0 18px;font-size:15px;line-height:1.45;color:#ffffff">Earn ${claim.credits === 1 ? 'it' : 'them'} with this visit: credits are added when you pay, based on your final bill. Create your free account in a few seconds to keep track of them and manage visits in a tap. Your booking details are already saved, so all you add is a password.</p>
          <a href="${esc(claimUrl)}" style="display:block;${F};font-size:16px;font-weight:700;text-align:center;text-decoration:none;padding:15px 8px;border-radius:999px;background:#ffffff;color:${deep}">Claim my credits</a>
          ${claim.goalText && !bar ? `<p style="${F};margin:12px 0 0;font-size:13px;color:${soft};text-align:center">${esc(claim.goalText)}</p>` : ''}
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
