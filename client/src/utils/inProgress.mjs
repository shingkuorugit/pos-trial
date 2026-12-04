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

/** started appointments + due ones (marked dueOnly), oldest start first. */
export function inProgressList(started, candidates, nowMs = Date.now()) {
  const seen = new Set((started ?? []).map(a => a.id))
  const due = (candidates ?? []).filter(a => !seen.has(a.id) && isDueNow(a, nowMs)).map(a => ({ ...a, dueOnly: true }))
  const startMs = a => Date.parse(firstStart(a) ?? '') || 0
  return [...(started ?? []), ...due].sort((a, b) => startMs(a) - startMs(b))
}
