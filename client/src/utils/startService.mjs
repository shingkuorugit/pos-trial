// "Start service" — pure logic. Turns the checkout cart into a started
// appointment on the calendar (now, back to back per tech), warns when a tech
// is not free for that long, and rebuilds a cart from an appointment so the
// big checkout can take payment for it later.
import { salonToUtc, notWorking, shiftsForDate, toMinutes } from './schedule.mjs'

/** Round down to a 5-minute mark, like the walk-in board. */
export const floor5 = min => Math.floor(min / 5) * 5

/**
 * Each tech's lines run one after another starting at `nowMin`.
 * Returns [{ lineId, techId, serviceId, serviceName, price, startMin, endMin }] in cart order.
 */
export function planStart({ cart, services, nowMin }) {
  const cursor = new Map()
  return cart.lines.map(l => {
    const svc = services.find(s => s.id === l.serviceId)
    const dur = Math.max(5, Number(svc?.duration_min) || 30)
    const startMin = cursor.get(l.techId) ?? nowMin
    cursor.set(l.techId, startMin + dur)
    return { lineId: l.id, techId: l.techId, serviceId: l.serviceId, serviceName: svc?.name ?? '', price: Number(l.price) || 0, startMin, endMin: startMin + dur, ...(l.requested ? { requested: true } : {}) }
  })
}

/**
 * The first thing in each tech's way. `items` = active appointment items
 * ({ tech_id, start_at, end_at }), `blocks` = blocked times ({ tech_id, start_at, end_at }).
 * Returns [{ techId, kind: 'appointment'|'blocked', startMs, endMs, busyNow }] (one per tech, earliest first).
 */
export function findConflicts({ plan, items = [], blocks = [], today }) {
  const out = []
  for (const techId of [...new Set(plan.map(p => p.techId))]) {
    const mine = plan.filter(p => p.techId === techId)
    const from = salonToUtc(today, Math.min(...mine.map(p => p.startMin))).getTime()
    const to = salonToUtc(today, Math.max(...mine.map(p => p.endMin))).getTime()
    const hits = [
      ...items.filter(i => i.tech_id === techId).map(i => ({ kind: 'appointment', s: Date.parse(i.start_at), e: Date.parse(i.end_at) })),
      ...blocks.filter(b => b.tech_id === techId).map(b => ({ kind: 'blocked', s: Date.parse(b.start_at), e: Date.parse(b.end_at) })),
    ].filter(h => h.s < to && h.e > from).sort((a, b) => a.s - b.s)
    if (hits[0]) out.push({ techId, kind: hits[0].kind, startMs: hits[0].s, endMs: hits[0].e, busyNow: hits[0].s <= from })
  }
  return out.sort((a, b) => a.startMs - b.startMs)
}

/**
 * Techs in the plan who are not working today, with why: 'closed' (salon closed), 'time_off',
 * 'dayOff' (their hours are set but not today, or a one-day change) or 'noHours' (no regular hours
 * set at all). `shiftData` = { patterns, overrides, timeOff } as from db.getShiftData. `reason` is
 * the owner's own note on the closed date / time off, when there is one. Only a warning: starting
 * anyway is allowed, so hours can be set afterwards.
 */
export function findUnavailable({ plan, shiftData, today }) {
  const out = []
  // Closing time = the latest shift end of anybody that day (hours are per tech; there is no separate salon-hours setting)
  const ids = new Set([...(shiftData?.patterns ?? []).map(p => p.tech_id), ...(shiftData?.overrides ?? []).map(o => o.tech_id)].filter(Boolean))
  let closeMin = null
  for (const id of ids) for (const s of shiftsForDate(shiftData ?? {}, id, today).shifts) closeMin = Math.max(closeMin ?? 0, toMinutes(s.end))
  for (const techId of [...new Set(plan.map(p => p.techId))]) {
    const w = notWorking(shiftData, techId, today)
    if (w) { out.push({ techId, ...w }); continue }
    // Working today: the whole run of services should sit inside one shift, and before closing
    const mine = plan.filter(p => p.techId === techId && Number.isFinite(p.startMin) && Number.isFinite(p.endMin))
    if (!mine.length) continue
    const startMin = Math.min(...mine.map(p => p.startMin)), endMin = Math.max(...mine.map(p => p.endMin))
    const shifts = shiftsForDate(shiftData ?? {}, techId, today).shifts.map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
    if (closeMin != null && endMin > closeMin) out.push({ techId, kind: 'afterClose', reason: '', startMin, endMin, closeMin })
    else if (!shifts.some(s => startMin >= s.start && endMin <= s.end)) {
      const s = shifts.find(x => startMin < x.end) ?? shifts[shifts.length - 1]
      out.push({ techId, kind: 'outsideShift', reason: '', startMin, endMin, shiftStart: s.start, shiftEnd: s.end })
    }
  }
  return out
}

/** appointment_items rows for db.createAppointment (all one guest). */
export function toItems(plan, today) {
  return plan.map(p => ({
    guest_index: 0, guest_name: null, service_id: p.serviceId, service_name: p.serviceName, tech_id: p.techId,
    // Only when the client asked for this tech (Staff recommendation: a request costs half the minutes)
    tech_requested: !!p.requested,
    start_at: salonToUtc(today, p.startMin).toISOString(), end_at: salonToUtc(today, p.endMin).toISOString(), price: p.price,
  }))
}

/**
 * Cart for an existing appointment. An add-on item (per `isAddon`) rides on the
 * latest main of the same tech. Returns { cart } or { error: 'gone' | 'missingService' }.
 */
export function cartFromAppointment(appt, { services, isAddon }) {
  if (!appt || ['completed', 'cancelled', 'no_show'].includes(appt.status)) return { error: 'gone' }
  const items = (appt.items ?? []).filter(i => i.active !== false)
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at) || (a.sort_order ?? 0) - (b.sort_order ?? 0))
  if (!items.length) return { error: 'gone' }
  const lines = []
  const lastMain = new Map()
  let n = 0
  for (const it of items) {
    const svc = services.find(s => s.id === it.service_id)
    if (!svc) return { error: 'missingService' }
    const parent = isAddon(svc) ? lastMain.get(it.tech_id) ?? null : null
    const id = `a${n++}-${it.id ?? ''}`
    lines.push({ id, techId: it.tech_id, serviceId: svc.id, price: Number(it.price) || 0, parentId: parent, ...(it.tech_requested ? { requested: true } : {}) })
    if (!parent) lastMain.set(it.tech_id, id)
  }
  const client = appt.client_id ? { id: appt.client_id, name: appt.customer_name ?? '' } : null
  const typed = !client && appt.customer_name && appt.customer_name !== 'Walk-in' ? appt.customer_name : ''
  // An online promo that came with the booking: its discount is already worked out (and may not stack with loyalty credits)
  const promo = Number(appt.promo_discount) > 0 ? { name: appt.promo_name || 'Promo', amount: Number(appt.promo_discount), stack: appt.promo_loyalty_stack === true } : null
  return { cart: { lines, discount: null, promo, client, customerName: typed, appointmentId: appt.id } }
}
