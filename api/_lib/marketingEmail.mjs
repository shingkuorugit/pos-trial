// ─────────────────────────────────────────────────────────────────────────────
// Emails the owner sends to clients from Clients → Email clients:
//   • 'promo'  — news / offers, only to clients who opted in (CASL)
//   • 'invite' — "create your online account" for clients imported from a CRM
// Pure (no I/O): used by api/_lib/clientMail.mjs for real sends, tests and the
// "send me a test" button.
//
// CASL: every email names the salon, gives its mailing address + a way to
// reach it, and has a working unsubscribe link (also as a List-Unsubscribe
// header, so Gmail / Apple Mail show their own one-click "Unsubscribe").
// ─────────────────────────────────────────────────────────────────────────────
import { richToEmailHtml, richToText, sanitizeRich, richIsEmpty } from '../../client/src/utils/richText.mjs'
import { brandPalette, normalizeHex } from '../../client/src/utils/branding.mjs'
import { safeUrl, salonLinks } from './clientEmail.mjs'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

import { SUBJECT_MAX, BUTTON_LABEL_MAX, INVITE_DEFAULTS } from '../../client/src/utils/clientMail.mjs'
export { SUBJECT_MAX, BUTTON_LABEL_MAX, INVITE_DEFAULTS }
/** Placeholder the owner can type in the subject or message. */
export const FIRST_NAME_TAG = '{first name}'

export function firstNameOf(name) {
  return String(name ?? '').trim().split(/\s+/)[0] || ''
}

/** "{first name}" → the client's first name ("there" when unknown, e.g. "Hi there"). */
export function personalize(text, name, { html = false } = {}) {
  const first = firstNameOf(name) || 'there'
  return String(text ?? '').replace(/\{\s*first[ _]?name\s*\}/gi, html ? esc(first) : first)
}

/** Brand colour for buttons/links (falls back to the app's pink). */
export function accentFor(brandColor) {
  const hex = normalizeHex(brandColor)
  const pal = hex ? brandPalette(hex) : null
  return pal?.shades?.[600] || '#db2777'
}

/**
 * The salon details every email must carry.
 * salon: { name, address, mapsUrl, contactEmail, contactPhone, logoUrl, websiteUrl, websiteLabel, brandColor }
 */
function footer(salon, unsubscribeUrl, reason, accent) {
  const name = salon?.name || 'Nail Salon'
  const links = salonLinks(salon ?? {})
  const logoUrl = safeUrl(salon?.logoUrl)
  const websiteUrl = safeUrl(salon?.websiteUrl)
  const websiteLabel = String(salon?.websiteLabel ?? '').trim() || (websiteUrl ? websiteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '') : '')
  const contact = [salon?.contactPhone, salon?.contactEmail].map(x => String(x ?? '').trim()).filter(Boolean)

  const text = [
    '',
    '—',
    name,
    links.address,
    contact.join(' · '),
    websiteUrl,
    '',
    reason,
    unsubscribeUrl && `Unsubscribe: ${unsubscribeUrl}`,
  ].filter(x => typeof x === 'string').join('\n')

  const logoImg = logoUrl ? `<img src="${esc(logoUrl)}" alt="${esc(name)}" width="140" style="display:block;margin:0 auto 10px;max-width:140px;max-height:80px;width:auto;height:auto;border:0">` : ''
  const html = `
    <tr><td align="center" style="padding:24px 24px 28px;border-top:1px solid #f3f4f6">
      ${logoImg ? (websiteUrl ? `<a href="${esc(websiteUrl)}" style="text-decoration:none">${logoImg}</a>` : logoImg) : ''}
      <p style="${F};margin:0;font-size:13px;font-weight:600;color:#374151">${esc(name)}</p>
      ${links.address ? `<p style="${F};margin:2px 0 0;font-size:12px;color:#6b7280">${esc(links.address)}</p>` : ''}
      ${contact.length ? `<p style="${F};margin:2px 0 0;font-size:12px;color:#6b7280">${contact.map(esc).join(' · ')}</p>` : ''}
      ${websiteUrl && !logoImg ? `<p style="${F};margin:2px 0 0;font-size:12px"><a href="${esc(websiteUrl)}" style="color:${accent}">${esc(websiteLabel)}</a></p>` : ''}
      <p style="${F};margin:14px 0 0;font-size:11px;line-height:1.5;color:#9ca3af">${esc(reason)}${unsubscribeUrl ? `<br><a href="${esc(unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline">Unsubscribe</a>` : ''}</p>
    </td></tr>`
  return { text, html }
}

function shell(title, inner) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f9fafb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb">
<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px">
${inner}
  </table>
</td></tr>
</table>
</body></html>`
}

function buttonHtml(href, label, accent) {
  return `
    <tr><td align="center" style="padding:22px 24px 6px">
      <a href="${esc(href)}" style="display:inline-block;${F};font-size:15px;font-weight:600;text-decoration:none;padding:13px 26px;border-radius:10px;background:${accent};color:#ffffff">${esc(label)}</a>
    </td></tr>`
}

/**
 * Promotion / news email.
 * @param msg   { subject, body (rich text), buttonLabel?, buttonUrl? }
 * @param client { name }
 * @returns { subject, text, html }
 */
export function buildPromoEmail({ msg, client, salon, unsubscribeUrl }) {
  const accent = accentFor(salon?.brandColor)
  const salonName = salon?.name || 'Nail Salon'
  const subject = personalize(msg.subject, client?.name).replace(/[\r\n]+/g, ' ').slice(0, SUBJECT_MAX)
  const body = sanitizeRich(personalize(sanitizeRich(msg.body), client?.name, { html: true }))
  const buttonUrl = safeUrl(msg.buttonUrl)
  const buttonLabel = String(msg.buttonLabel ?? '').trim().slice(0, BUTTON_LABEL_MAX)
  const reason = `You're getting this email because you agreed to receive news and offers from ${salonName}.`
  const foot = footer(salon, unsubscribeUrl, reason, accent)
  const base = `${F};font-size:15px;line-height:1.55;color:#374151`

  const text = [
    richIsEmpty(body) ? '' : richToText(body).trim(),
    buttonUrl && buttonLabel ? `\n${buttonLabel}: ${buttonUrl}` : '',
    foot.text,
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim()

  const html = shell(subject, `
    <tr><td style="padding:28px 24px 0">
      <p style="${F};margin:0 0 14px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:${accent}">${esc(salonName)}</p>
      <div style="${base}">${richToEmailHtml(body, base)}</div>
    </td></tr>
    ${buttonUrl && buttonLabel ? buttonHtml(buttonUrl, buttonLabel, accent) : ''}
    <tr><td style="height:12px"></td></tr>
    ${foot.html}`)
  return { subject, text, html }
}


/** "Create your online account" invite (link valid for INVITE_DAYS). */
export function buildInviteEmail({ msg, client, salon, inviteUrl, unsubscribeUrl, days }) {
  const accent = accentFor(salon?.brandColor)
  const salonName = salon?.name || 'Nail Salon'
  const fill = s => String(s ?? '').replace(/\{\s*salon\s*\}/gi, salonName)
  const subject = personalize(fill(msg.subject || INVITE_DEFAULTS.subject), client?.name).replace(/[\r\n]+/g, ' ').slice(0, SUBJECT_MAX)
  const body = sanitizeRich(personalize(fill(sanitizeRich(msg.body || INVITE_DEFAULTS.body)), client?.name, { html: true }))
  const label = String(msg.buttonLabel ?? '').trim().slice(0, BUTTON_LABEL_MAX) || INVITE_DEFAULTS.buttonLabel
  const note = `Your login will be ${client?.email}. This link works for ${days} days and only for you, so please don't forward this email.`
  const reason = `You're getting this email because you're a client of ${salonName}.`
  const foot = footer(salon, unsubscribeUrl, reason, accent)
  const base = `${F};font-size:15px;line-height:1.55;color:#374151`

  const text = [
    richToText(body).trim(),
    `\n${label}: ${inviteUrl}`,
    `\n${note}`,
    foot.text,
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim()

  const html = shell(subject, `
    <tr><td style="padding:28px 24px 0">
      <p style="${F};margin:0 0 14px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:${accent}">${esc(salonName)}</p>
      <div style="${base}">${richToEmailHtml(body, base)}</div>
    </td></tr>
    ${buttonHtml(inviteUrl, label, accent)}
    <tr><td style="padding:10px 24px 12px">
      <p style="${F};margin:0;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">${esc(note)}</p>
    </td></tr>
    ${foot.html}`)
  return { subject, text, html }
}
