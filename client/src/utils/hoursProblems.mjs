// Bookings whose tech is not on duty at that time (pure — shared by the Calendar, Today and the
// warnings shown before hours / time off / closed dates are saved).
//
// Hours are stored as rules (see schedule.mjs), so changing a rule, adding time off or closing a
// date can leave bookings that were made earlier with nobody working. Nothing moves them
// automatically: they are flagged until staff move the booking or the hours are put right.
import { notWorking, shiftsForDate, toMinutes, utcToSalon, addDays, formatMinutes, formatDateLabel } from './schedule.mjs'

/** Statuses that still need someone on duty (arrived / started are already in the chair). */
export const HOURS_CHECK_STATUSES = ['pending', 'booked']

/**
 * Is one appointment item (a service with a tech and a start/end) covered by that tech's hours?
 * Returns null when fine, else { itemId, techId, date, start, end, kind, reason } where kind is
 * notWorking()'s ('closed' | 'time_off' | 'dayOff' | 'noHours') or 'outside' (works that day, but
 * the booking is not inside one of their shifts).
 */
export function itemIssue(item, shiftData) {
  const s = utcToSalon(item.start_at)
  const e = utcToSalon(item.end_at)
  const start = s.minutes
  const end = e.date === s.date ? e.minutes : 1440
  const base = { itemId: item.id, techId: item.tech_id, date: s.date, start, end }
  const w = notWorking(shiftData, item.tech_id, s.date)
  if (w) return { ...base, ...w }
  const { shifts } = shiftsForDate(shiftData ?? {}, item.tech_id, s.date)
  if (shifts.some(x => start >= toMinutes(x.start) && end <= toMinutes(x.end))) return null
  return { ...base, kind: 'outside', reason: '' }
}

/**
 * Every live (pending / booked) appointment from `today` on with a service nobody is on duty for.
 * Techs who are inactive are skipped (the Calendar flags those separately).
 * Returns [{ appt, issues: [...itemIssue] }], earliest first.
 */
export function findHoursProblems({ appointments, shiftData, activeTechIds, today }) {
  const out = []
  for (const appt of appointments ?? []) {
    if (!HOURS_CHECK_STATUSES.includes(appt.status)) continue
    const issues = []
    for (const it of appt.items ?? []) {
      if (it.active === false) continue
      if (utcToSalon(it.start_at).date < today) continue
      // An inactive tech can't serve anyone: flag it until the booking moves to someone active.
      const issue = activeTechIds.has(it.tech_id)
        ? itemIssue(it, shiftData)
        : { ...itemIssue(it, {}), kind: 'inactive', reason: '' }
      if (issue) issues.push(issue)
    }
    if (issues.length) out.push({ appt, issues })
  }
  const first = p => `${p.issues[0].date} ${String(p.issues[0].start).padStart(4, '0')}`
  return out.sort((a, b) => first(a).localeCompare(first(b)))
}

/** Problems in `after` that were not already there in `before` (by service item). */
export function newlyAffected(before, after) {
  const was = new Set(before.flatMap(p => p.issues.map(i => i.itemId)))
  return after
    .map(p => ({ ...p, issues: p.issues.filter(i => !was.has(i.itemId)) }))
    .filter(p => p.issues.length)
}

// ── What saving would do to the hours (same rules as db.saveShiftPattern / endShiftPatterns) ──

/** Patterns after saving a tech's regular shifts from `startDate`. */
export function patternsAfterSave(patterns, techId, { startDate, repeatWeeks, shifts, endDate = null }) {
  const prevEnd = addDays(startDate, -1)
  const rest = patterns
    .filter(p => p.tech_id !== techId || p.start_date < startDate)
    .map(p => (p.tech_id === techId && (!p.end_date || p.end_date >= startDate) ? { ...p, end_date: prevEnd } : p))
  return [...rest, { tech_id: techId, start_date: startDate, end_date: endDate, repeat_weeks: repeatWeeks, shifts }]
}

/** Patterns after clearing a tech's regular hours from `fromDate`. */
export function patternsAfterEnd(patterns, techId, fromDate) {
  return patterns
    .filter(p => p.tech_id !== techId || p.start_date < fromDate)
    .map(p => (p.tech_id === techId && (!p.end_date || p.end_date >= fromDate) ? { ...p, end_date: addDays(fromDate, -1) } : p))
}

/** One line per affected booking, for a confirm box: "Jane · Wed, Dec 9 · 2:00 PM (Mai)". */
export function describeProblems(problems, techs, max = 6) {
  const nameOf = id => techs.find(x => x.id === id)?.name ?? ''
  const lines = problems.slice(0, max).map(p => {
    const i = p.issues[0]
    return `${p.appt.customer_name || '—'} · ${formatDateLabel(i.date)} · ${formatMinutes(i.start)} (${nameOf(i.techId)})`
  })
  if (problems.length > max) lines.push(`+ ${problems.length - max}`)
  return lines.join('\n')
}
