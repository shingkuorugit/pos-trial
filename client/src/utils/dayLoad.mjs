// ─────────────────────────────────────────────────────────────────────────────
// Per-day "who is busy and how much commission do they have" — pure, shared by
// the public booking API and the staff calendar's fair-share suggestion.
// ─────────────────────────────────────────────────────────────────────────────
import { addDays, utcToSalon } from './schedule.mjs'

const NOT_COUNTED = ['completed', 'no_show', 'cancelled'] // completed ones count through their slip

/**
 * @param items  appointment_items rows: { appointment_id, tech_id, start_at, end_at, price, appointment: { status } }
 * @param blocks blocked_times rows: { tech_id, start_at, end_at }
 * @param slips  slips rows: { date, is_voided, line_items: [{ tech_id, commission_amount }] }
 * @param pctFor techId → commission % (0–1)
 * @returns {
 *   busyByDate:       Map date → Map techId → [{ start, end, kind: 'appt'|'block' }]
 *   commissionByDate: Map date → Map techId → $ (slips + expected from open bookings)
 * }
 */
export function summarizeDays({ items = [], blocks = [], slips = [], pctFor = () => 0, excludeApptId = null }) {
  const busyByDate = new Map()
  const add = (techId, startAt, endAt, kind) => {
    const s = utcToSalon(startAt)
    const e = utcToSalon(endAt)
    // Split anything crossing midnight into per-day pieces
    for (let d = s.date; d <= e.date; d = addDays(d, 1)) {
      const start = d === s.date ? s.minutes : 0
      const end = d === e.date ? e.minutes : 1440
      if (end <= start) continue
      if (!busyByDate.has(d)) busyByDate.set(d, new Map())
      const m = busyByDate.get(d)
      if (!m.has(techId)) m.set(techId, [])
      m.get(techId).push({ start, end, kind })
    }
  }

  const commissionByDate = new Map()
  const addCommission = (date, techId, amount) => {
    if (!amount) return
    if (!commissionByDate.has(date)) commissionByDate.set(date, new Map())
    const m = commissionByDate.get(date)
    m.set(techId, (m.get(techId) ?? 0) + amount)
  }

  for (const i of items) {
    if (excludeApptId && i.appointment_id === excludeApptId) continue
    const status = i.appointment?.status
    if (status === 'cancelled') continue
    add(i.tech_id, i.start_at, i.end_at, 'appt')
    if (NOT_COUNTED.includes(status)) continue
    addCommission(utcToSalon(i.start_at).date, i.tech_id, (Number(i.price) || 0) * (Number(pctFor(i.tech_id)) || 0))
  }
  for (const b of blocks) add(b.tech_id, b.start_at, b.end_at, 'block')
  for (const sl of slips) {
    if (sl.is_voided) continue
    for (const li of sl.line_items ?? []) addCommission(sl.date, li.tech_id, Number(li.commission_amount) || 0)
  }
  return { busyByDate, commissionByDate }
}
