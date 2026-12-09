// ─────────────────────────────────────────────────────────────────────────────
// Per-day "who is busy and how much commission do they have" — pure, shared by
// the public booking API and the staff calendar's fair-share suggestion.
// ─────────────────────────────────────────────────────────────────────────────
import { addDays, utcToSalon } from './schedule.mjs'
import { turnMinutes } from './waitTime.mjs'

const NOT_COUNTED = ['completed', 'no_show', 'cancelled'] // completed ones count through their slip

/**
 * @param items  appointment_items rows: { appointment_id, tech_id, start_at, end_at, price, appointment: { status } }
 * @param blocks blocked_times rows: { tech_id, start_at, end_at }
 * @param slips  slips rows: { date, is_voided, line_items: [{ tech_id, commission_amount }] }
 * @param pctFor techId → commission % (0–1)
 * @param durationFor serviceId → catalog minutes (for slips entered without an appointment)
 *   Optional extra fields used for the wait-time turns (utils/waitTime.mjs):
 *   items: tech_requested, appointment.slip_id · slips: id, created_at, line_items[].service_id,
 *   line_items[].is_gift_card / is_product / tech_requested
 * @returns {
 *   busyByDate:       Map date → Map techId → [{ start, end, kind: 'appt'|'block' }]
 *   commissionByDate: Map date → Map techId → $ (slips + expected from open bookings)
 *   turnsByDate:      Map date → Map techId → [{ start, minutes }] services that cost wait time
 * }
 */
export function summarizeDays({ items = [], blocks = [], slips = [], pctFor = () => 0, durationFor = () => 30, excludeApptId = null, requestPct = 50, isAddon = () => false }) {
  const busyByDate = new Map()
  const add = (techId, startAt, endAt, kind, flex = null) => {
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
      m.get(techId).push({ start, end, kind, ...(flex ? { flex } : {}) })
    }
  }

  const commissionByDate = new Map()
  const addCommission = (date, techId, amount) => {
    if (!amount) return
    if (!commissionByDate.has(date)) commissionByDate.set(date, new Map())
    const m = commissionByDate.get(date)
    m.set(techId, (m.get(techId) ?? 0) + amount)
  }

  // Wait-time turns: each started service costs its booked length (half if requested).
  const turnsByDate = new Map()
  const addTurn = (date, techId, start, minutes) => {
    if (!techId || !(minutes > 0)) return
    if (!turnsByDate.has(date)) turnsByDate.set(date, new Map())
    const m = turnsByDate.get(date)
    if (!m.has(techId)) m.set(techId, [])
    m.get(techId).push({ start, minutes })
  }
  const voidedSlips = new Set(slips.filter(sl => sl.is_voided).map(sl => sl.id))
  const linkedSlips = new Set(items.map(i => i.appointment?.slip_id).filter(Boolean))

  for (const i of items) {
    if (excludeApptId && i.appointment_id === excludeApptId) continue
    const status = i.appointment?.status
    if (status === 'cancelled') continue
    // A flexible "any" booking that has not started (booked/pending, not checked in) may be moved to another tech
    const flex = i.flexible && ['booked', 'pending'].includes(status) && !i.appointment?.slip_id
      ? { group: `${i.appointment_id}:${i.guest_index ?? 0}:${i.tech_id}`, itemId: i.id, serviceId: i.service_id, addon: !!isAddon(i.service_id), apptId: i.appointment_id } : null
    add(i.tech_id, i.start_at, i.end_at, 'appt', flex)
    if (status !== 'no_show' && !voidedSlips.has(i.appointment?.slip_id)) {
      const s = utcToSalon(i.start_at)
      // "Tech finished" shortens end_at but the turn still costs the booked length (planned_end_at), so finishing early earns no extra turn priority
      const len = (Date.parse(i.planned_end_at ?? i.end_at) - Date.parse(i.start_at)) / 60000
      addTurn(s.date, i.tech_id, s.minutes, turnMinutes(len, Boolean(i.tech_requested), requestPct))
    }
    if (NOT_COUNTED.includes(status)) continue
    addCommission(utcToSalon(i.start_at).date, i.tech_id, (Number(i.price) || 0) * (Number(pctFor(i.tech_id)) || 0))
  }
  for (const b of blocks) add(b.tech_id, b.start_at, b.end_at, 'block')
  for (const sl of slips) {
    if (sl.is_voided) continue
    for (const li of sl.line_items ?? []) addCommission(sl.date, li.tech_id, Number(li.commission_amount) || 0)
    // A sale with no appointment behind it (New Entry, or paid at the walk-in checkout
    // without "Start service") costs the catalog minutes, ending when the slip was saved.
    if (linkedSlips.has(sl.id) || !sl.created_at) continue
    const savedAt = utcToSalon(sl.created_at)
    for (const li of sl.line_items ?? []) {
      if (li.is_gift_card || li.is_product) continue
      const len = Number(durationFor(li.service_id)) || 30
      addTurn(sl.date, li.tech_id, Math.max(0, savedAt.minutes - len), turnMinutes(len, Boolean(li.tech_requested), requestPct))
    }
  }
  return { busyByDate, commissionByDate, turnsByDate }
}
