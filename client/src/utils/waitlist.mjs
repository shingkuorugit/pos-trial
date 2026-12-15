// Waitlist rules (pure, shared by the booking API, the staff calendar and /book).
// A waitlist entry = one guest's services + the dates, weekdays and start-time range the client would accept.
import { formatMinutes, addDays } from './schedule.mjs'

export const MAX_SPAN_DAYS = 60
export const MAX_ACTIVE_PER_EMAIL = 5
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** 0 = Sunday ... 6 = Saturday for a YYYY-MM-DD date (calendar arithmetic, no time zone involved). */
export function weekdayOf(date) {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
}

/**
 * Validate what a client (or staff member) typed. Returns { ok: true, window } or { ok: false, error }.
 * window = { dateFrom, dateTo, days (array 0-6, or null = any day), startMin, endMin }.
 */
export function cleanWindow(raw, { today, lastDate }) {
  const dateFrom = String(raw?.dateFrom ?? '')
  const dateTo = String(raw?.dateTo ?? '')
  if (!DATE_RE.test(dateFrom) || !DATE_RE.test(dateTo)) return { ok: false, error: 'Please choose the dates you can come.' }
  if (dateTo < dateFrom) return { ok: false, error: 'The last date must be on or after the first date.' }
  if (dateFrom < today) return { ok: false, error: 'The first date can\'t be in the past.' }
  if (dateTo > lastDate) return { ok: false, error: 'That is further ahead than the salon takes bookings.' }
  if (daysBetween(dateFrom, dateTo) + 1 > MAX_SPAN_DAYS) return { ok: false, error: `Please choose at most ${MAX_SPAN_DAYS} days.` }
  const startMin = Number(raw?.startMin ?? 0)
  const endMin = Number(raw?.endMin ?? 1440)
  if (!Number.isInteger(startMin) || !Number.isInteger(endMin) || startMin < 0 || endMin > 1440 || startMin >= endMin) {
    return { ok: false, error: 'Please choose a time range that starts before it ends.' }
  }
  let days = null
  if (Array.isArray(raw?.days)) {
    const set = [...new Set(raw.days.map(Number))]
    if (set.some(d => !Number.isInteger(d) || d < 0 || d > 6)) return { ok: false, error: 'Please choose valid days.' }
    days = set.length === 0 || set.length === 7 ? null : set.sort((a, b) => a - b)
  }
  return { ok: true, window: { dateFrom, dateTo, days, startMin, endMin } }
}

/** Does this entry want this date at all? (inside the range and an allowed weekday) */
export function entryWantsDate(entry, date) {
  if (date < entry.date_from || date > entry.date_to) return false
  const days = entry.days_of_week
  return !Array.isArray(days) || days.length === 0 || days.includes(weekdayOf(date))
}

/**
 * The start time to offer for one date: the earliest free start inside the client's time range.
 * `slots` = [{ start }] free starts for the entry's services on `date`.
 * `before` = { date, start } (optional): only times strictly earlier than this (a client who already has a later booking).
 * `skip` = starts on this date this person was already offered (they didn't take it, so don't send it again).
 * Returns minutes or null.
 */
export function pickOfferStart(entry, date, slots, before = null, skip = []) {
  if (!entryWantsDate(entry, date)) return null
  const ok = (slots ?? []).map(s => s.start).filter(m => m >= entry.start_min && m <= entry.end_min)
    .filter(m => !before || date < before.date || (date === before.date && m < before.start))
    .filter(m => !skip.includes(m))
  return ok.length ? Math.min(...ok) : null
}

/** Offers that count against the per-time cap are the ones still open. */
export function offerIsLive(offer, now = Date.now()) {
  return offer.status === 'sent' && Date.parse(offer.expires_at) > now
}

export function offerExpiresAt(now, minutes) {
  return new Date(now + Math.max(5, Math.min(24 * 60, Math.floor(Number(minutes) || 30))) * 60000).toISOString()
}

/** "Mon, Wed, Fri · 9:00 AM–1:00 PM · Dec 15 to Dec 31" for lists and emails. */
export function describeWindow(entry) {
  const days = Array.isArray(entry.days_of_week) && entry.days_of_week.length ? entry.days_of_week.map(d => DAY_SHORT[d]).join(', ') : 'Any day'
  const times = entry.start_min <= 0 && entry.end_min >= 1440 ? 'any time' : `${formatMinutes(entry.start_min)}–${formatMinutes(entry.end_min)}`
  const span = entry.date_from === entry.date_to ? entry.date_from : `${entry.date_from} to ${entry.date_to}`
  return `${days} · ${times} · ${span}`
}

/** Days to re-scan when the waitlist is checked by hand: from today to the furthest date anyone is waiting for. */
export function datesToScan(entries, today, max = 60) {
  const out = new Set()
  for (const e of entries) {
    for (let d = e.date_from < today ? today : e.date_from, n = 0; d <= e.date_to && n < max; d = addDays(d, 1), n++) out.add(d)
  }
  return [...out].sort().slice(0, max)
}
