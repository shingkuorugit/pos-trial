// "In progress" on the walk-in checkout = customers being served right now:
//   • appointments with status 'started' (Start service, or staff set Started), plus
//   • booked / arrived appointments whose start time has PASSED today (nobody has to press
//     anything: 1:05pm, booked for 1:00pm → it is on the list).
// The second group is worked out here when the list is built. The appointment's real status is
// NOT changed (so the activity log doesn't flag every no-show as "cancelled after start" and
// Calendar / Today keep showing it as booked). Pending (waiting for approval) bookings never count.
import { utcToSalon } from './schedule.mjs'

export const DUE_STATUSES = ['booked', 'arrived']

/** How many days back the list reaches: visits from earlier days that nobody cleared show on the "Previous days" tab. */
export const PREVIOUS_DAYS = 7
/** Statuses that still need clearing (checkout, no-show or cancel) once their day is over. */
export const OPEN_STATUSES = ['booked', 'arrived', 'started']

const firstStart = appt => (appt?.items ?? [])
  .filter(i => i.active !== false && i.start_at)
  .map(i => i.start_at).sort()[0] ?? null

/** Is this booked/arrived appointment due now: its first service started earlier today (salon time)? */
export function isDueNow(appt, nowMs = Date.now()) {
  if (!appt || !DUE_STATUSES.includes(appt.status)) return false
  const first = firstStart(appt)
  if (!first) return false
  const startMs = Date.parse(first)
  if (!(startMs <= nowMs)) return false
  return utcToSalon(new Date(startMs)).date === utcToSalon(new Date(nowMs)).date
}

/** Minutes ahead that a booked/arrived appointment already shows on the In progress list (who is about to walk in; early arrivals can be marked Arrived). */
export const SOON_MIN = 20

/** Is this booked/arrived appointment starting within the next SOON_MIN minutes (not yet due)? */
export function isStartingSoon(appt, nowMs = Date.now(), withinMin = SOON_MIN) {
  if (!appt || !DUE_STATUSES.includes(appt.status)) return false
  const first = firstStart(appt)
  if (!first) return false
  const startMs = Date.parse(first)
  return startMs > nowMs && startMs <= nowMs + withinMin * 60000
}

/** Salon date (YYYY-MM-DD) of the first service, or null. */
export const apptDate = appt => { const f = firstStart(appt); return f ? utcToSalon(new Date(f)).date : null }

/** Is this open visit from an earlier day (salon time)? */
export function isPreviousDay(appt, nowMs = Date.now()) {
  if (!appt || !OPEN_STATUSES.includes(appt.status)) return false
  const d = apptDate(appt)
  return !!d && d < utcToSalon(new Date(nowMs)).date
}

/** started appointments + due ones (marked dueOnly) + ones starting within SOON_MIN minutes (marked soon), oldest start first. */
export function inProgressList(started, candidates, nowMs = Date.now()) {
  const seen = new Set((started ?? []).map(a => a.id))
  const prev = (candidates ?? []).filter(a => !seen.has(a.id) && isPreviousDay(a, nowMs)).map(a => ({ ...a, previous: true }))
  const due = (candidates ?? []).filter(a => !seen.has(a.id) && isDueNow(a, nowMs)).map(a => ({ ...a, dueOnly: true }))
  const soon = (candidates ?? []).filter(a => !seen.has(a.id) && isStartingSoon(a, nowMs)).map(a => ({ ...a, soon: true }))
  const startMs = a => Date.parse(firstStart(a) ?? '') || 0
  const startedMarked = (started ?? []).map(a => (isPreviousDay(a, nowMs) ? { ...a, previous: true } : a))
  return [...startedMarked, ...prev, ...due, ...soon].sort((a, b) => startMs(a) - startMs(b))
}

/**
 * Techs of a visit that is being worked on (status started, or Arrived / Start was pressed) who could press "Finish": they have a service
 * that began and nothing later in this visit. Returns [{ techId, minutesLeft }]; minutesLeft is 0 when the service is already past its
 * booked end (Finish then only records the time). Hidden once Finish was pressed and nothing is still running.
 */
export function runningTechs(appt, nowMs = Date.now()) {
  if (!appt || !(appt.status === 'started' || appt.service_started_at || appt.arrived_at)) return []
  const items = (appt.items ?? []).filter(i => i.active !== false && i.start_at && i.end_at)
  const out = []
  for (const techId of [...new Set(items.map(i => i.tech_id))]) {
    const mine = items.filter(i => i.tech_id === techId)
    if (mine.some(i => Date.parse(i.start_at) > nowMs)) continue
    const begun = mine.filter(i => Date.parse(i.start_at) <= nowMs)
    if (!begun.length) continue
    const left = Math.max(0, ...begun.map(i => (Date.parse(i.end_at) - nowMs) / 60000))
    if (left < 1 && appt.service_end_marked) continue
    out.push({ techId, minutesLeft: left >= 1 ? Math.round(left) : 0 })
  }
  return out
}

/** The stages of the In progress board, left to right. */
export const VISIT_STAGES = ['expected', 'waiting', 'working', 'ready']

/**
 * Which stage a visit is in, so the board can group the cards:
 *   ready    = Finish was pressed for everyone who was running (done, waiting to pay)
 *   working  = being worked on (status started, or Start was pressed)
 *   waiting  = Arrived was pressed (or status arrived), work not started
 *   expected = booked / due, not here yet
 */
export function visitStage(appt, nowMs = Date.now()) {
  if (!appt) return 'expected'
  const started = appt.status === 'started' || !!appt.service_started_at
  if (appt.service_end_marked && runningTechs(appt, nowMs).length === 0 && (started || appt.arrived_at)) return 'ready'
  if (started) return 'working'
  if (appt.arrived_at || appt.status === 'arrived') return 'waiting'
  return 'expected'
}

/**
 * How far through the booked time an in-service visit is: minutes since the service started (Start pressed, else the first booked
 * start) against the total length of its services. null when it is not being worked on or has no length.
 * -> { elapsedMin, totalMin, pct (0-100), over }
 */
export function serviceProgress(appt, nowMs = Date.now()) {
  if (!appt || (appt.status !== 'started' && !appt.service_started_at)) return null
  const items = (appt.items ?? []).filter(i => i.active !== false && i.start_at && i.end_at)
  const totalMs = items.reduce((n, i) => n + Math.max(0, Date.parse(i.end_at) - Date.parse(i.start_at)), 0)
  const startIso = appt.service_started_at || items.map(i => i.start_at).sort()[0]
  if (!(totalMs > 0) || !startIso) return null
  const elapsedMs = Math.max(0, nowMs - Date.parse(startIso))
  return { elapsedMin: Math.floor(elapsedMs / 60000), totalMin: Math.round(totalMs / 60000), pct: Math.min(100, (elapsedMs / totalMs) * 100), over: elapsedMs > totalMs }
}
