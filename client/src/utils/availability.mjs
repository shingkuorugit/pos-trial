// ─────────────────────────────────────────────────────────────────────────────
// Online-booking availability engine — pure functions, no database access.
// Runs on the server (api/_lib/booking.mjs). Times are salon-local minutes.
//
// Rules (same as Fresha):
//  • One guest's services run back to back, in the order chosen.
//  • Guests in a group all start at the same time (different techs).
//  • A service must fit entirely inside one of the tech's shifts that day,
//    and not overlap any booking or blocked time.
//  • "Any available" picks a qualified free tech — preferring the tech already
//    doing that guest's previous service, then the least busy tech that day.
// ─────────────────────────────────────────────────────────────────────────────
import { shiftsForDate, toMinutes } from './schedule.mjs'

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end
}

/**
 * @param {object} day
 *   techs:      [{ id }] techs that can be booked online
 *   qualified:  Set of `${techId}:${serviceId}`
 *   shiftData:  { patterns, overrides, timeOff }
 *   busy:       Map techId → [{ start, end }] minutes already taken that date
 *   date:       'YYYY-MM-DD'
 * @returns per-tech context for that date
 */
export function buildDay({ techs, qualified, shiftData, busy, date }) {
  const byTech = new Map()
  for (const t of techs) {
    const shifts = shiftsForDate(shiftData, t.id, date).shifts
      .map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
    const taken = busy.get(t.id) ?? []
    const load = taken.reduce((s, b) => s + (b.end - b.start), 0)
    byTech.set(t.id, { shifts, taken, load })
  }
  return { date, techs, qualified, byTech }
}

function techFree(day, techId, iv, tentative) {
  const ctx = day.byTech.get(techId)
  if (!ctx) return false
  if (!ctx.shifts.some(s => iv.start >= s.start && iv.end <= s.end)) return false
  if (ctx.taken.some(b => overlaps(b, iv))) return false
  if (tentative.some(x => x.techId === techId && overlaps(x, iv))) return false
  return true
}

/**
 * Lay out every service for a given start time.
 * guests: [{ lines: [{ serviceId, duration, techId|null }] }]
 */
function layout(guests, start) {
  const slots = []
  guests.forEach((g, gi) => {
    let t = start
    g.lines.forEach((l, li) => {
      slots.push({ gi, li, serviceId: l.serviceId, techId: l.techId ?? null, start: t, end: t + l.duration })
      t += l.duration
    })
  })
  return slots
}

/**
 * Try to assign a tech to every service starting at `start`.
 * Returns [{ gi, li, techId, start, end, requested }] or null.
 */
export function assignAt(day, guests, start) {
  const slots = layout(guests, start)
  // Specific techs first (no choice), then "any" ones.
  const order = [...slots.keys()].sort((a, b) => (slots[a].techId ? 0 : 1) - (slots[b].techId ? 0 : 1))
  const chosen = new Array(slots.length)
  const tentative = []

  function dfs(k) {
    if (k === order.length) return true
    const idx = order[k]
    const s = slots[idx]
    let candidates
    if (s.techId) {
      candidates = [s.techId]
    } else {
      const prev = s.li > 0 ? chosen[slots.findIndex(x => x.gi === s.gi && x.li === s.li - 1)] : null
      candidates = day.techs.map(t => t.id)
        .filter(id => day.qualified.has(`${id}:${s.serviceId}`))
        .sort((a, b) =>
          (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
          (day.byTech.get(a)?.load ?? 0) - (day.byTech.get(b)?.load ?? 0))
    }
    for (const techId of candidates) {
      if (s.techId && !day.qualified.has(`${techId}:${s.serviceId}`)) continue
      if (!techFree(day, techId, s, tentative)) continue
      chosen[idx] = techId
      tentative.push({ techId, start: s.start, end: s.end })
      if (dfs(k + 1)) return true
      tentative.pop()
      chosen[idx] = undefined
    }
    return false
  }

  if (!dfs(0)) return null
  return slots.map((s, i) => ({ gi: s.gi, li: s.li, techId: chosen[i], start: s.start, end: s.end, requested: Boolean(s.techId) }))
}

/**
 * All start times (minutes) on this day that work for the whole booking.
 * interval: slot step in minutes. earliest: first allowed minute (min notice).
 */
export function findStartTimes(day, guests, { interval = 15, earliest = 0 } = {}) {
  const relevant = new Set()
  for (const g of guests) for (const l of g.lines) {
    if (l.techId) relevant.add(l.techId)
    else day.techs.forEach(t => { if (day.qualified.has(`${t.id}:${l.serviceId}`)) relevant.add(t.id) })
  }
  let lo = Infinity, hi = -Infinity
  for (const id of relevant) {
    for (const s of day.byTech.get(id)?.shifts ?? []) { lo = Math.min(lo, s.start); hi = Math.max(hi, s.end) }
  }
  if (lo === Infinity) return []

  const longest = Math.max(...guests.map(g => g.lines.reduce((s, l) => s + l.duration, 0)))
  const first = Math.ceil(Math.max(lo, earliest) / interval) * interval
  const out = []
  for (let start = first; start + longest <= hi; start += interval) {
    if (assignAt(day, guests, start)) out.push(start)
  }
  return out
}
