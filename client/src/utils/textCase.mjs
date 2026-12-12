// Typing helpers shared by the staff app, the booking pages and the booking API (pure).
// Names: first letter of every word capital, the rest small ("mary-ann O'BRIEN" -> "Mary-Ann O'Brien").
// Emails: all small. Neither trims, so they can be applied on every key press without eating spaces.

export function nameCase(value) {
  return String(value ?? '').toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase())
}

export function emailCase(value) {
  return String(value ?? '').toLowerCase()
}
