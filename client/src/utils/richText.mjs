// Small rich-text format for the owner's "More info" box in client emails
// (app_settings.client_email_extra). Shared by the Admin editor and the email
// builder (api/_lib/clientEmail.mjs) — keep it pure.
//
// Stored markup is deliberately tiny: <p>, <br>, <strong>, <em>, <u> and
// <span data-size="sm|lg|xl">. sanitizeRich() is the gatekeeper: anything else
// (tags, attributes, links, scripts, styles) is dropped or escaped, so the
// stored value is safe to drop into an email whatever was saved.

export const RICH_SIZES = { sm: 12, lg: 18, xl: 24 } // px; normal = 14
export const RICH_MAX = 20000

const ENTITY = /&(amp|lt|gt|quot|#39|nbsp);/y
function escText(t) {
  let out = ''
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (c === '&') { ENTITY.lastIndex = i; const m = ENTITY.exec(t); if (m) { out += m[0]; i += m[0].length - 1; continue } out += '&amp;' }
    else if (c === '<') out += '&lt;'
    else if (c === '>') out += '&gt;'
    else if (c === '"') out += '&quot;'
    else out += c
  }
  return out
}

/** Keep only the allowed markup; balance tags; escape everything else. */
export function sanitizeRich(input) {
  const src = String(input ?? '').slice(0, RICH_MAX)
  const out = []
  const stack = []
  for (const part of src.split(/(<[^>]*>)/)) {
    if (!part) continue
    const m = part.match(/^<(\/?)([a-zA-Z]+)([^>]*)>$/)
    if (!m) { out.push(escText(part)); continue } // not a tag (e.g. "a < b"): show it as text
    const [, end, rawName, attrs] = m
    const name = rawName.toLowerCase()
    if (name === 'br') { out.push('<br>'); continue }
    const tag = { p: 'p', div: 'p', strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', span: 'span' }[name]
    if (!tag) continue
    if (end) { closeTag(tag); continue }
    if (tag === 'p') { closeTag('p') }
    if (tag === 'span') {
      const size = attrs.match(/data-size\s*=\s*["']?(sm|lg|xl)\b/i)?.[1]?.toLowerCase()
      out.push(size ? `<span data-size="${size}">` : '<span>')
    } else out.push(`<${tag}>`)
    stack.push(tag)
  }
  while (stack.length) out.push(`</${stack.pop()}>`)
  return out.join('').replace(/<span><\/span>|<(strong|em|u)><\/\1>/g, '')

  // Close `tag` and anything opened inside it; ignore a close with no opener.
  function closeTag(tag) {
    const i = stack.lastIndexOf(tag)
    if (i < 0) return
    while (stack.length > i) out.push(`</${stack.pop()}>`)
  }
}

/** True when the box has no visible text. */
export function richIsEmpty(clean) {
  return richToText(clean).trim() === ''
}

/** Clean markup → inline-styled HTML for an email. */
export function richToEmailHtml(clean, baseStyle = '') {
  return sanitizeRich(clean)
    .replace(/<p>/g, `<p style="margin:0 0 12px;${baseStyle}">`)
    .replace(/<span data-size="(sm|lg|xl)">/g, (_, s) => `<span style="font-size:${RICH_SIZES[s]}px;line-height:1.4">`)
    .replace(/<strong>/g, '<strong style="font-weight:700">')
}

/** Clean markup → plain text (for the text/plain part of the email). */
export function richToText(clean) {
  return sanitizeRich(clean)
    .replace(/<br>/g, '\n')
    .replace(/<\/p>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
