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
export function buildClientEmail({ kind, summary, appt, salon, baseUrl = '' }) {
  const heading = HEADINGS[kind] ?? HEADINGS.confirmed
  const salonName = salon?.name || 'Nail Salon'
  // Booking and request emails open with a plain thank-you
  const intro = kind === 'confirmed' ? `Thanks for booking with ${salonName}! Your appointment is confirmed and we look forward to seeing you.`
    : kind === 'pending' ? `Thanks for booking with ${salonName}! We received your request and will confirm it shortly.`
    : (INTROS[kind] ?? '')
  const name = appt?.customer_name || 'there'
  const code = summary?.code ?? appt?.booking_code ?? ''
  const when = [dateLabel(summary?.date), timeRange(summary)].filter(Boolean).join(' · ')
  const links = salonLinks(salon ?? {})
  const live = !['cancelled', 'cancelled_salon', 'declined'].includes(kind)
  const manageUrl = live && baseUrl && code ? `${baseUrl}/book/manage?code=${encodeURIComponent(code)}` : ''
  const extra = live && !richIsEmpty(salon?.extraHtml) ? salon.extraHtml : ''
  const logoUrl = safeUrl(salon?.logoUrl)
  const websiteUrl = safeUrl(salon?.websiteUrl)
  const websiteLabel = String(salon?.websiteLabel ?? '').trim() || (websiteUrl ? websiteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '') : '')
  const showTax = live && summary && Number(summary.taxAmount) > 0
  const services = live ? (summary?.guests ?? []).flatMap(g => g.services.map(s => ({ ...s, guest: (summary.guests.length > 1 ? g.name : '') }))) : []

  // ── Plain text (fallback for clients that don't show HTML) ──
  const text = [
    heading.toUpperCase(),
    '',
    `Hi ${name},`,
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
    manageUrl && `\nManage your booking: ${manageUrl}`,
    '',
    `— ${salonName}`,
    websiteUrl && `${websiteLabel}: ${websiteUrl}`,
  ].filter(x => typeof x === 'string').join('\n').replace(/\n{3,}/g, '\n\n')

  // ── HTML ──
  const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
  const button = (href, label, primary) => `
    <td style="padding:6px">
      <a href="${esc(href)}" style="display:inline-block;${F};font-size:15px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:10px;${primary ? 'background:#db2777;color:#ffffff;border:1px solid #db2777' : 'background:#ffffff;color:#db2777;border:1px solid #f9a8d4'}">${esc(label)}</a>
    </td>`
  const buttons = [
    live && links.directionsUrl && button(links.directionsUrl, 'Directions', false),
    manageUrl && button(manageUrl, 'Manage booking', true),
  ].filter(Boolean).join('')
  const row = (label, value) => value ? `
    <tr>
      <td style="${F};font-size:14px;color:#6b7280;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap">${esc(label)}</td>
      <td style="${F};font-size:14px;color:#111827;padding:4px 0">${value}</td>
    </tr>` : ''
  const serviceRows = services.map(s => `
    <tr>
      <td style="${F};font-size:14px;color:#111827;padding:6px 0;border-top:1px solid #f3f4f6">${s.guest ? `<span style="color:#6b7280">${esc(s.guest)}: </span>` : ''}${esc(s.name)}${s.flexible ? '' : `<br><span style="font-size:12px;color:#6b7280">with ${esc(s.tech)}</span>`}</td>
      <td align="right" style="${F};font-size:14px;color:#111827;padding:6px 0;border-top:1px solid #f3f4f6;white-space:nowrap">${esc(money(s.price))}</td>
    </tr>`).join('')
  const addressHtml = links.address
    ? (links.mapUrl ? `<a href="${esc(links.mapUrl)}" style="color:#db2777;text-decoration:underline">${esc(links.address)}</a>` : esc(links.address))
    : ''

  // Footer: the logo IS the website link when there's a logo; otherwise the
  // owner's link text is shown instead.
  const logoImg = logoUrl ? `<img src="${esc(logoUrl)}" alt="${esc(salonName)}" width="160" style="display:block;margin:0 auto;max-width:160px;max-height:90px;width:auto;height:auto;border:0">` : ''
  const logoHtml = logoImg
    ? `<div style="margin:0 0 12px">${websiteUrl ? `<a href="${esc(websiteUrl)}" style="display:inline-block;text-decoration:none">${logoImg}</a>` : logoImg}</div>`
    : ''

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f9fafb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb">
<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px">
    <tr><td style="padding:28px 24px 8px">
      <p style="${F};margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#db2777">${esc(salonName)}</p>
      <h1 style="${F};margin:0;font-size:32px;line-height:1.2;font-weight:800;color:#111827">${esc(heading)}</h1>
    </td></tr>
    <tr><td style="padding:12px 24px 0">
      <p style="${F};margin:0 0 6px;font-size:14px;color:#111827">Hi ${esc(name)},</p>
      <p style="${F};margin:0;font-size:14px;color:#374151">${esc(intro)}</p>
    </td></tr>
    <tr><td style="padding:16px 24px 0">
      <table role="presentation" cellpadding="0" cellspacing="0">
        ${row('When', esc(when))}
        ${row('Where', addressHtml)}
        ${row('Booking ID', code ? `<span style="font-family:Menlo,Consolas,monospace;letter-spacing:.08em;font-weight:700">${esc(code)}</span>` : '')}
      </table>
    </td></tr>
    ${services.length ? `
    <tr><td style="padding:16px 24px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${serviceRows}
        ${showTax ? `
        <tr>
          <td style="${F};font-size:12px;color:#6b7280;padding:8px 0 2px;border-top:1px solid #e5e7eb">Subtotal</td>
          <td align="right" style="${F};font-size:12px;color:#6b7280;padding:8px 0 2px;border-top:1px solid #e5e7eb">${esc(money(summary.subtotal))}</td>
        </tr>
        <tr>
          <td style="${F};font-size:12px;color:#6b7280;padding:2px 0 6px">Tax (${esc(pct(summary.taxRate))})</td>
          <td align="right" style="${F};font-size:12px;color:#6b7280;padding:2px 0 6px">${esc(money(summary.taxAmount))}</td>
        </tr>` : ''}
        <tr>
          <td style="${F};font-size:14px;font-weight:700;color:#111827;padding:8px 0;border-top:1px solid #e5e7eb">Total</td>
          <td align="right" style="${F};font-size:14px;font-weight:700;color:#111827;padding:8px 0;border-top:1px solid #e5e7eb">${esc(money(summary.total))}</td>
        </tr>
      </table>
    </td></tr>` : ''}
    ${extra ? `
    <tr><td style="padding:20px 24px 0">
      <div style="border-top:1px solid #e5e7eb;padding-top:16px;${F};font-size:14px;line-height:1.5;color:#374151">${richToEmailHtml(extra, `${F};font-size:14px;line-height:1.5;color:#374151`)}</div>
    </td></tr>` : ''}
    ${buttons ? `
    <tr><td align="center" style="padding:20px 18px 4px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>${buttons}</tr></table>
    </td></tr>` : ''}
    <tr><td align="center" style="padding:24px 24px 28px">
      ${logoHtml}
      <p style="${F};margin:0;font-size:13px;color:#6b7280">— ${esc(salonName)}</p>
      ${websiteUrl && !logoUrl ? `<p style="${F};margin:6px 0 0;font-size:13px"><a href="${esc(websiteUrl)}" style="color:#db2777;text-decoration:underline">${esc(websiteLabel)}</a></p>` : ''}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`

  return { subject: `${SUBJECTS[kind] ?? SUBJECTS.confirmed} — ${salonName}`, text, html }
}
