// "In progress" on the walk-in checkout = customers being served right now:
//   • appointments with status 'started' (Start service, or staff set Started), plus
//   • booked / arrived appointments whose start time has PASSED today (nobody has to press
//     anything: 1:05pm, booked for 1:00pm → it is on the list).
// The second group is worked out here when the list is built. The appointment's real status is
// NOT changed (so the activity log doesn't flag every no-show as "cancelled after start" and
// Calendar / Today keep showing it as booked). Pending (waiting for approval) bookings never count.
import { utcToSalon } from './schedule.mjs'

export const DUE_STATUSES = ['booked', 'arrived']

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

/** started appointments + due ones (marked dueOnly) + ones starting within SOON_MIN minutes (marked soon), oldest start first. */
export function inProgressList(started, candidates, nowMs = Date.now()) {
  const seen = new Set((started ?? []).map(a => a.id))
  const due = (candidates ?? []).filter(a => !seen.has(a.id) && isDueNow(a, nowMs)).map(a => ({ ...a, dueOnly: true }))
  const soon = (candidates ?? []).filter(a => !seen.has(a.id) && isStartingSoon(a, nowMs)).map(a => ({ ...a, soon: true }))
  const startMs = a => Date.parse(firstStart(a) ?? '') || 0
  return [...(started ?? []), ...due, ...soon].sort((a, b) => startMs(a) - startMs(b))
}

/**
 * Techs of a visit that is being worked on (status started, or Start was pressed) who could press "Tech finished" now: they have a service running (started, not yet
 * past its end by a minute or more) and nothing later in this visit. Returns [{ techId, minutesLeft }].
 */
export function runningTechs(appt, nowMs = Date.now()) {
  if (!appt || !(appt.status === 'started' || appt.service_started_at)) return []
  const items = (appt.items ?? []).filter(i => i.active !== false && i.start_at && i.end_at)
  const out = []
  for (const techId of [...new Set(items.map(i => i.tech_id))]) {
    const mine = items.filter(i => i.tech_id === techId)
    if (mine.some(i => Date.parse(i.start_at) > nowMs)) continue
    const left = Math.max(0, ...mine.filter(i => Date.parse(i.start_at) <= nowMs).map(i => (Date.parse(i.end_at) - nowMs) / 60000))
    if (left >= 1) out.push({ techId, minutesLeft: Math.round(left) })
  }
  return out
}
