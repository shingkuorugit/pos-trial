// Split a visit across two techs so the client finishes sooner (pure logic, no database).
//
// Offered by staff when a client with an "ANY professional" booking checks in and their tech is busy,
// or by hand from the calendar. Nothing here moves anything: it only proposes where each service unit
// (a main service plus its add-ons) could go. Example: Ana has 5-6 manicure then 6-7 pedicure; Maria is
// free at 5. Maria takes the pedicure at 5-6 in parallel, the visit ends at 6 instead of 7.

import { techFree } from './availability.mjs'

export const MIN_SAVING = 15      // minutes a split must save before the check-in offer appears
export const MAX_PARALLEL = 2     // a client can only be with two people at once
const STEP = 5
const MAX_UNITS = 8

/**
 * Units of a visit: [{ key, serviceId, itemIds, techId, start, end, duration, flexible, requested, exclusiveGroup }]
 * from appointment_items rows (already ordered by start). An add-on row joins the unit before it.
 */
export function unitsOf(items, isAddon = () => false) {
  const units = []
  for (const it of items) {
    const start = it.start, end = it.end
    const last = units[units.length - 1]
    if (last && isAddon(it.serviceId) && it.techId === last.techId) {
      last.itemIds.push(it.id); last.end = Math.max(last.end, end); last.duration = last.end - last.start
      last.price += Number(it.price) || 0
      last.flexible = last.flexible && Boolean(it.flexible)
      last.requested = last.requested || Boolean(it.requested)
      continue
    }
    units.push({
      key: it.id, serviceId: it.serviceId, itemIds: [it.id], techId: it.techId, start, end, duration: end - start, price: Number(it.price) || 0,
      flexible: Boolean(it.flexible), requested: Boolean(it.requested), exclusiveGroup: it.exclusiveGroup || null,
    })
  }
  return units
}

const overlap = (a, b) => a.start < b.end && b.start < a.end

/** Highest number of units running at the same moment. */
function peak(ivs) {
  let best = 0
  for (const x of ivs) best = Math.max(best, ivs.filter(y => y.start <= x.start && x.start < y.end).length)
  return best
}

function groupsClash(placed) {
  return placed.some((a, i) => a.exclusiveGroup && placed.some((b, j) => j > i && b.exclusiveGroup === a.exclusiveGroup && overlap(a, b)))
}

/**
 * Best way to split. `day` is a buildDay() context WITHOUT this appointment's own bookings (and flex off).
 * opts: { units, techId (the tech the visit is with), from (first minute usable: now or the booked start),
 *         qualified(techId, serviceId) → bool, allowFixed (also units not flagged flexible) }
 * Returns null when nothing is better, else
 * { baselineEnd, end, saved, placements: [{ key, itemIds, techId, start, end, moved, preferred }], moved: [...] }
 */
export function planSplit(day, { units, techId, from, qualified, allowFixed = false }) {
  if (!units || units.length < 2 || units.length > MAX_UNITS) return null
  const S0 = from
  const total = units.reduce((s, u) => s + u.duration, 0)
  const baselineEnd = S0 + total
  // The tech the visit is with always keeps the biggest service (highest price, then longest, then the first one)
  const anchor = units.reduce((best, u, i) => (u.price > units[best].price || (u.price === units[best].price && u.duration > units[best].duration) ? i : best), 0)
  const movable = units.map((u, i) => (i !== anchor && (u.flexible || allowFixed)) ? i : -1).filter(i => i >= 0)
  if (!movable.length) return null
  const others = day.techs.map(t => t.id).filter(id => id !== techId)

  let best = null
  const n = movable.length
  for (let mask = 1; mask < (1 << n); mask++) {
    const move = new Set(movable.filter((_, b) => mask & (1 << b)))
    if (move.size >= units.length) continue          // keep at least one on the booked tech
    // what stays: back to back from S0
    let t = S0
    const placed = []
    units.forEach((u, i) => {
      if (move.has(i)) return
      placed.push({ ...u, techId, start: t, end: t + u.duration, moved: false })
      t += u.duration
    })
    // what moves: earliest free start on any other qualified tech
    const tentative = []
    let ok = true
    for (const i of [...move].sort((a, b) => units[b].duration - units[a].duration)) {
      const u = units[i]
      let pick = null
      for (const b of others) {
        if (!qualified(b, u.serviceId)) continue
        for (let s = S0; s <= S0 + 600; s += STEP) {
          const iv = { start: s, end: s + u.duration, gi: 0 }
          if (!techFree(day, b, iv, tentative)) continue
          const trial = [...placed, { ...u, start: s, end: s + u.duration }]
          if (peak(trial) > MAX_PARALLEL || groupsClash(trial)) continue
          if (!pick || s < pick.start) pick = { techId: b, start: s, end: s + u.duration }
          break
        }
      }
      if (!pick) { ok = false; break }
      tentative.push({ techId: pick.techId, start: pick.start, end: pick.end, gi: 0 })
      placed.push({ ...u, ...pick, moved: true })
    }
    if (!ok) continue
    const end = Math.max(...placed.map(p => p.end))
    const moves = placed.filter(p => p.moved).length
    if (!best || end < best.end || (end === best.end && moves < best.moves)) best = { end, moves, placed }
  }
  if (!best || best.end >= baselineEnd) return null
  const order = new Map(units.map((u, i) => [u.key, i]))
  const placements = best.placed
    .sort((a, b) => order.get(a.key) - order.get(b.key))
    .map(p => ({ key: p.key, itemIds: p.itemIds, serviceId: p.serviceId, techId: p.techId, start: p.start, end: p.end, moved: p.moved, preferred: p.moved && !p.flexible }))
  return { baselineEnd, end: best.end, saved: baselineEnd - best.end, placements, moved: placements.filter(p => p.moved) }
}

/** The check-in offer only appears when it saves enough to matter. */
export const worthOffering = plan => Boolean(plan && plan.saved >= MIN_SAVING)
