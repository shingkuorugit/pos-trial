// ─────────────────────────────────────────────────────────────────────────────
// Scheduling helpers — pure functions, no Supabase access.
// Shared by the staff screens and (later) the public booking API.
//
// Dates are 'YYYY-MM-DD' strings in salon-local time (America/Toronto).
// Times are 'HH:MM' 24-hour strings in salon-local time.
// ─────────────────────────────────────────────────────────────────────────────

export const WEEKDAYS = [
  { day: 1, short: 'Mon', long: 'Monday' },
  { day: 2, short: 'Tue', long: 'Tuesday' },
  { day: 3, short: 'Wed', long: 'Wednesday' },
  { day: 4, short: 'Thu', long: 'Thursday' },
  { day: 5, short: 'Fri', long: 'Friday' },
  { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 7, short: 'Sun', long: 'Sunday' },
]

// ── Date helpers (UTC-noon math so DST never shifts the day) ────────────────
function toUtcNoon(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12))
}

function fromUtc(dt) {
  return dt.toISOString().slice(0, 10)
}

export function addDays(dateStr, n) {
  const dt = toUtcNoon(dateStr)
  dt.setUTCDate(dt.getUTCDate() + n)
  return fromUtc(dt)
}

/** 1 = Monday … 7 = Sunday */
export function isoWeekday(dateStr) {
  const d = toUtcNoon(dateStr).getUTCDay()
  return d === 0 ? 7 : d
}

export function mondayOf(dateStr) {
  return addDays(dateStr, 1 - isoWeekday(dateStr))
}

export function daysBetween(fromStr, toStr) {
  return Math.round((toUtcNoon(toStr) - toUtcNoon(fromStr)) / 86400000)
}

export function weekDates(mondayStr) {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayStr, i))
}

export function formatDateLabel(dateStr, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return toUtcNoon(dateStr).toLocaleDateString('en-CA', { ...opts, timeZone: 'UTC' })
}

// ── Time helpers ────────────────────────────────────────────────────────────
export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function fromMinutes(mins) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** '13:30' → '1:30pm' */
export function formatTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  const suffix = h >= 12 ? 'pm' : 'am'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`
}

export function formatShifts(shifts) {
  return shifts.map(s => `${formatTime(s.start)} – ${formatTime(s.end)}`).join(', ')
}

export function shiftMinutes(shifts) {
  return shifts.reduce((sum, s) => sum + Math.max(0, toMinutes(s.end) - toMinutes(s.start)), 0)
}

export function formatHours(mins) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m}min`
  return m === 0 ? `${h}h` : `${h}h ${m}min`
}

export function formatDuration(mins) {
  return formatHours(mins)
}

/** Returns an error message, or null if the list of shifts is valid. */
export function validateShifts(shifts) {
  const sorted = [...shifts].sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i]
    if (!s.start || !s.end) return 'Every shift needs a start and end time'
    if (toMinutes(s.end) <= toMinutes(s.start)) return 'A shift ends before it starts'
    if (i > 0 && toMinutes(s.start) < toMinutes(sorted[i - 1].end)) return 'Shifts on the same day overlap'
  }
  return null
}

function sortShifts(shifts) {
  return [...shifts]
    .map(s => ({ start: s.start, end: s.end }))
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
}

// ── Pattern resolution ──────────────────────────────────────────────────────

/** The regular pattern in effect for a tech on a date, or null. */
export function patternForDate(patterns, techId, dateStr) {
  let best = null
  for (const p of patterns) {
    if (p.tech_id !== techId) continue
    if (p.start_date > dateStr) continue
    if (p.end_date && p.end_date < dateStr) continue
    if (!best || p.start_date > best.start_date) best = p
  }
  return best
}

/** Which week (1-based) of a repeating pattern a date falls in. */
export function patternWeekFor(pattern, dateStr) {
  const weeks = daysBetween(mondayOf(pattern.start_date), mondayOf(dateStr)) / 7
  return (((weeks % pattern.repeat_weeks) + pattern.repeat_weeks) % pattern.repeat_weeks) + 1
}

/** Shifts from the regular pattern only (ignores overrides and time off). */
export function regularShiftsFor(patterns, techId, dateStr) {
  const pattern = patternForDate(patterns, techId, dateStr)
  if (!pattern) return []
  const week = patternWeekFor(pattern, dateStr)
  const day = isoWeekday(dateStr)
  return sortShifts((pattern.shifts ?? []).filter(s => (s.week ?? 1) === week && s.day === day))
}

function inRange(dateStr, row) {
  return row.start_date <= dateStr && row.end_date >= dateStr
}

/**
 * The hours a tech actually works on a date.
 * Order of precedence:
 *   business closed  →  tech time off  →  single-day change  →  regular shifts
 *
 * @param {object} data  { patterns, overrides, timeOff }
 * @returns {{ shifts: {start,end}[], source: 'closed'|'time_off'|'override'|'regular'|'none', reason?: string }}
 */
export function shiftsForDate(data, techId, dateStr) {
  const { patterns = [], overrides = [], timeOff = [] } = data

  const closed = timeOff.find(r => r.tech_id == null && inRange(dateStr, r))
  if (closed) return { shifts: [], source: 'closed', reason: closed.reason }

  const off = timeOff.find(r => r.tech_id === techId && inRange(dateStr, r))
  if (off) return { shifts: [], source: 'time_off', reason: off.reason }

  const override = overrides.find(o => o.tech_id === techId && o.date === dateStr)
  if (override) return { shifts: sortShifts(override.shifts ?? []), source: 'override' }

  const regular = regularShiftsFor(patterns, techId, dateStr)
  return { shifts: regular, source: regular.length ? 'regular' : 'none' }
}

/**
 * Does a tech have regular hours from `dateStr` onwards? (a pattern with at least one shift that
 * hasn't ended). Without it nobody can book them online, however far ahead.
 */
export function techHasHours(patterns, techId, dateStr) {
  return (patterns ?? []).some(p => p.tech_id === techId && (p.shifts ?? []).length > 0 && (!p.end_date || p.end_date >= dateStr))
}

/**
 * Why a tech has no shift on a date, or null when they do work: { kind, reason } with kind
 * 'closed' (salon closed) | 'time_off' | 'dayOff' (hours set, not that day / empty one-day change)
 * | 'noHours' (no regular hours at all). `reason` = the owner's own note, when there is one.
 */
export function notWorking(shiftData, techId, dateStr) {
  const r = shiftsForDate(shiftData ?? {}, techId, dateStr)
  if (r.shifts.length) return null
  let kind = r.source === 'closed' ? 'closed' : r.source === 'time_off' ? 'time_off' : 'dayOff'
  if (r.source === 'none' && !techHasHours(shiftData?.patterns, techId, dateStr)) kind = 'noHours'
  return { kind, reason: r.reason ?? '' }
}

/** Active techs with no regular hours set (see techHasHours). */
export function techsWithoutHours(techs, patterns, dateStr) {
  return (techs ?? []).filter(x => x.is_active !== false && !techHasHours(patterns, x.id, dateStr))
}

// ── Tech calendar colours (pastel palette) ──────────────────────────────────
export const TECH_COLORS = [
  '#93c5fd', '#f9a8d4', '#86efac', '#fcd34d', '#c4b5fd',
  '#fdba74', '#67e8f9', '#fca5a5', '#a5b4fc', '#bef264',
]

/** A tech's chosen colour, or a stable default derived from their id. */
export function techColor(tech) {
  if (tech?.calendar_color) return tech.calendar_color
  const id = tech?.id ?? ''
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return TECH_COLORS[h % TECH_COLORS.length]
}

export const DEFAULT_SHIFT = { start: '10:00', end: '19:00' }

// ── Time zone (salon time is always America/Toronto) ────────────────────────
export const SALON_TZ = 'America/Toronto'

const tzFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: SALON_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

function zonedParts(date) {
  const p = Object.fromEntries(tzFormatter.formatToParts(date).map(x => [x.type, x.value]))
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second }
}

/** Minutes the salon clock is ahead of UTC at a given instant (e.g. -300 in winter). */
function tzOffsetMin(date) {
  const p = zonedParts(date)
  const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s)
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000)
}

/** Salon-local date + minutes-after-midnight → Date (UTC instant). */
export function salonToUtc(dateStr, minutes) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, 0, 0) + minutes * 60000
  let ts = guess - tzOffsetMin(new Date(guess)) * 60000
  const off2 = tzOffsetMin(new Date(ts))
  ts = guess - off2 * 60000
  return new Date(ts)
}

/** Date | ISO string → { date: 'YYYY-MM-DD', minutes } in salon-local time. */
export function utcToSalon(input) {
  const p = zonedParts(input instanceof Date ? input : new Date(input))
  const date = `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
  return { date, minutes: p.h * 60 + p.mi }
}

/** Current salon-local minutes after midnight. */
export function salonNowMinutes() {
  return utcToSalon(new Date()).minutes
}

/** Minutes after midnight → '1:30pm' */
export function formatMinutes(mins) {
  return formatTime(fromMinutes(((mins % 1440) + 1440) % 1440))
}
