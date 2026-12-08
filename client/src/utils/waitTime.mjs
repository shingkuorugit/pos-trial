// ─────────────────────────────────────────────────────────────────────────────
// Staff recommendation: "Accumulated wait time Minus service time" — pure math,
// shared by the staff screens (calendar, walk-in board, walk-in checkout) and
// the online booking API. Chosen in Admin → Nail techs → Staff recommendation
// (app_settings.tech_suggest_mode = 'wait_time'; default 'fair_share').
//
// A tech's wait time at minute `at` of the day:
//   + every minute of their SCHEDULED shifts up to `at` (lunch and blocked time
//     still count — techs can't gain by not recording a break), starting from
//     their CHECK-IN (Today page) when they checked in after the shift started.
//     Checking in early doesn't add time; without a check-in we assume on time.
//   − the booked length of every service they have started up to `at`
//     (an appointment counts once it starts, not when it is booked)
//   − a service the client ASKED for costs only HALF its length (rewards techs
//     who build repeat clients)
// No-shows, cancellations and voided sales cost nothing. Everyone starts each
// day at 0. The free, qualified tech with the MOST wait time gets the client.
// Equal wait times go by check-in order (first in goes first); techs nobody
// checked in follow, by name order rotated one place per day.
// Once anyone has checked in today, techs who haven't aren't offered for a
// service starting now (they aren't here yet). Later times assume the schedule.
// ─────────────────────────────────────────────────────────────────────────────

export const SUGGEST_FAIR = 'fair_share'
export const SUGGEST_WAIT = 'wait_time'

// ── Rotation settings (Admin → Settings → Turn rotation) ─────────────────────
export const ROTATION_DEFAULTS = {
  requestPct: 50,            // % of the service time a requested service costs
  bookedSoonMin: 30,         // Today's line: booking within this many minutes → not "Next"
  requireCheckin: true,      // once anyone checks in, others aren't offered walk-ins now
  earlyCheckinCounts: false, // checking in before the shift builds wait time
  breaksCount: true,         // blocked time (lunch, breaks) builds wait time
}
/** app_settings key for each option. */
export const ROTATION_KEYS = {
  requestPct: 'rotation_request_pct',
  bookedSoonMin: 'rotation_booked_soon_min',
  requireCheckin: 'rotation_require_checkin',
  earlyCheckinCounts: 'rotation_early_checkin',
  breaksCount: 'rotation_breaks_count',
}
const numIn = (v, lo, hi, dflt) => {
  const n = Number(v)
  return v === '' || v == null || !Number.isFinite(n) ? dflt : Math.min(hi, Math.max(lo, Math.round(n)))
}
const boolOr = (v, dflt) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : dflt)

/** Settings object (app_settings key → value) → rotation options, with safe defaults. */
export function rotationOptionsOf(s = {}) {
  const d = ROTATION_DEFAULTS
  return {
    requestPct: numIn(s[ROTATION_KEYS.requestPct], 0, 100, d.requestPct),
    bookedSoonMin: numIn(s[ROTATION_KEYS.bookedSoonMin], 0, 180, d.bookedSoonMin),
    requireCheckin: boolOr(s[ROTATION_KEYS.requireCheckin], d.requireCheckin),
    earlyCheckinCounts: boolOr(s[ROTATION_KEYS.earlyCheckinCounts], d.earlyCheckinCounts),
    breaksCount: boolOr(s[ROTATION_KEYS.breaksCount], d.breaksCount),
  }
}

/** The saved setting → a mode (anything unknown = the default fair share). */
export const suggestModeOf = v => (v === SUGGEST_WAIT ? SUGGEST_WAIT : SUGGEST_FAIR)

/**
 * The owner's on/off switch for the turn system (Admin → Turn rotation, app_settings.turn_system).
 * Off: no "next in line" recommendation at the checkout, no check-in line, no rotation options; the
 * calendar / online "any professional" pick simply uses fair share. A salon that never touched the switch
 * keeps what it had: on if it was already using wait time, otherwise off.
 */
export const turnSystemOn = (s = {}) =>
  s.turn_system === 'true' ? true : s.turn_system === 'false' ? false : suggestModeOf(s.tech_suggest_mode) === SUGGEST_WAIT

/** The mode actually in force: the saved mode while the turn system is on, otherwise fair share. */
export const effectiveSuggestMode = (s = {}) => (turnSystemOn(s) ? suggestModeOf(s.tech_suggest_mode) : SUGGEST_FAIR)

/** Minutes one service costs: its booked length, or `requestPct`% of it when the client asked for that tech. */
export function turnMinutes(minutes, requested = false, requestPct = ROTATION_DEFAULTS.requestPct) {
  const m = Math.max(0, Number(minutes) || 0)
  return requested ? m * requestPct / 100 : m
}

/** The windows [begin, end) that build wait time: each shift, starting at a late check-in
 *  (or at an early one, when early check-ins count — first shift only). */
function earningWindows(shifts, from, earlyCounts) {
  const first = shifts.length ? Math.min(...shifts.map(s => s.start)) : null
  return shifts.map(s => {
    if (from == null) return { start: s.start, end: s.end }
    const begin = earlyCounts && s.start === first && from < s.start ? from : Math.max(s.start, from)
    return { start: begin, end: s.end }
  })
}

/**
 * Scheduled shift minutes before `at`, counting from `from` (a late check-in) when later.
 * shifts: [{ start, end }] in salon minutes. earlyCounts: an early check-in counts from itself.
 */
export function shiftMinutesBefore(shifts = [], at, from = null, earlyCounts = false) {
  return earningWindows(shifts, from, earlyCounts).reduce((sum, w) => sum + Math.max(0, Math.min(at, w.end) - w.start), 0)
}

/**
 * Wait time at `at`. turns: [{ start, minutes }] (minutes already reduced for requests).
 * A turn counts from the moment it starts. blocks: [{ start, end }] blocked time, which
 * stops building wait time only when opts.breaksCount is false.
 */
export function waitMinutes({ shifts = [], turns = [], checkin = null, blocks = [] }, at, opts = ROTATION_DEFAULTS) {
  const used = turns.reduce((sum, x) => sum + (x.start <= at ? x.minutes : 0), 0)
  let earned = shiftMinutesBefore(shifts, at, checkin, opts.earlyCheckinCounts)
  if (opts.breaksCount === false) {
    for (const w of earningWindows(shifts, checkin, opts.earlyCheckinCounts)) {
      const winEnd = Math.min(at, w.end)
      for (const b of blocks) earned -= Math.max(0, Math.min(winEnd, b.end) - Math.max(w.start, b.start))
    }
  }
  return earned - used
}

/** Minutes past salon midnight for a timestamp (fractional, so 9:00:20 beats 9:00:40). */
export function checkinMinutes(checkedInAtIso, midnightUtcMs) {
  const ms = Date.parse(checkedInAtIso)
  return Number.isFinite(ms) ? (ms - midnightUtcMs) / 60000 : null
}

/** A service starting within this many minutes of now needs the tech checked in. */
export const HERE_NOW_MIN = 15

/**
 * In wait-time mode on today: is the tech not here yet for a service at `start`?
 * Only once somebody has checked in today (a salon that doesn't use the button keeps the schedule).
 */
export function notHereYet({ checkins, now, rotation }, techId, start) {
  if (rotation?.requireCheckin === false) return false
  if (now == null || !checkins?.size) return false
  return start < now + HERE_NOW_MIN && !checkins.has(techId)
}

/** tech_checkins rows for one date → Map techId → check-in minute. */
export function checkinMap(rows = [], midnightUtcMs) {
  const out = new Map()
  for (const r of rows) {
    const min = checkinMinutes(r.checked_in_at, midnightUtcMs)
    if (r.tech_id && min != null) out.set(r.tech_id, min)
  }
  return out
}

/** Day number of a 'YYYY-MM-DD' date (for the daily tie rotation). */
const dayNumber = date => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000) || 0

/**
 * Tie-break order for a date: checked-in techs by check-in time (first in first),
 * then the rest by name, rotated one place per day.
 * checkins: Map techId → check-in minute. Returns Map techId → rank (0 goes first).
 */
export function tieRanks(techs = [], date, checkins = new Map()) {
  const ids = [...techs]
    .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')) || String(a.id).localeCompare(String(b.id)))
    .map(t => t.id)
  const n = ids.length
  const shift = n ? ((dayNumber(date) % n) + n) % n : 0
  const rotation = new Map(ids.map((id, i) => [id, (i - shift + n) % n]))
  const order = [...ids].sort((a, b) =>
    (checkins.get(a) ?? Infinity) - (checkins.get(b) ?? Infinity) || rotation.get(a) - rotation.get(b))
  return new Map(order.map((id, i) => [id, i]))
}
