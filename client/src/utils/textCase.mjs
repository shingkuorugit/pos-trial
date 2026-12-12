// Typing helpers shared by the staff app, the booking pages and the booking API (pure).
// Names: first letter of every word capital, the rest small ("mary-ann O'BRIEN" -> "Mary-Ann O'Brien").
// Emails: all small. Neither trims, so they can be applied on every key press without eating spaces.

export function nameCase(value) {
  return String(value ?? '').toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase())
}

export function emailCase(value) {
  return String(value ?? '').toLowerCase()
}

/**
 * A box that takes either a phone number or an email (Manage booking "Phone or email you booked with"):
 * anything with a letter or @ is an email (all small); otherwise a phone number shown as 416-555-0101
 * (a leading 1 is dropped, a "+" number is left as typed).
 */
export function phoneOrEmailCase(value) {
  const v = String(value ?? '')
  if (/[a-z@]/i.test(v)) return v.toLowerCase()
  if (v.trim().startsWith('+')) return v
  let d = v.replace(/\D/g, '')
  if (d.length > 10 && d[0] === '1') d = d.slice(1)
  d = d.slice(0, 10)
  let out = d.slice(0, 3)
  if (d.length > 3) out += '-' + d.slice(3, 6)
  if (d.length > 6) out += '-' + d.slice(6)
  return out
}
