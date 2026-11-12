// ─────────────────────────────────────────────────────────────────────────────
// Online-booking availability engine — pure functions, no database access.
// Runs on the server (api/_lib/booking.mjs). Times are salon-local minutes.
//
// Rules (same as Fresha):
//  • One guest's services run back to back, in the order chosen.
//  • Guests in a group all start at the same time (different techs) — unless the
//    group says it can take turns (maxStay), then guests may start later, one
//    after another, as long as the whole visit fits within maxStay minutes.
//  • A guest may also carry a fixed `offset` (minutes after the start) — used
//    when rescheduling so a staggered booking keeps its shape.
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
    let t = start + (g.offset ?? 0)
    g.lines.forEach((l, li) => {
      slots.push({ gi, li, serviceId: l.serviceId, techId: l.techId ?? null, start: t, end: t + l.duration })
      t += l.duration
    })
  })
  return slots
}

/** Qualified techs for a line, previous tech first, then the least busy. */
function candidatesFor(day, line, prev) {
  if (line.techId) return day.qualified.has(`${line.techId}:${line.serviceId}`) ? [line.techId] : []
  return day.techs.map(t => t.id)
    .filter(id => day.qualified.has(`${id}:${line.serviceId}`))
    .sort((a, b) =>
      (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
      (day.byTech.get(a)?.load ?? 0) - (day.byTech.get(b)?.load ?? 0))
}

const guestMinutes = g => g.lines.reduce((s, l) => s + l.duration, 0)

/**
 * Try to assign a tech to every service starting at `start`.
 * opts.maxStay (minutes): the group may take turns — each guest can start
 * later than `start` (in `opts.step` increments) as long as everything ends
 * within maxStay of `start`. Someone always starts at `start`.
 * Returns [{ gi, li, techId, start, end, requested }] or null.
 */
export function assignAt(day, guests, start, opts = {}) {
  if (opts.maxStay && guests.length > 1) return assignTakingTurns(day, guests, start, opts)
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

// Search budget per start time, so a busy day can't make the search slow.
const TURN_BUDGET = 4000

function assignTakingTurns(day, guests, start, { maxStay, step = 15 }) {
  const lengths = guests.map(guestMinutes)
  const limit = Math.max(maxStay, ...lengths) // never stricter than starting together
  const out = []
  const tentative = []
  let budget = TURN_BUDGET

  // Guests in order; each tries the earliest offset that works (0 = start together).
  function guest(gi, someoneAtStart) {
    if (gi === guests.length) return true
    const last = gi === guests.length - 1
    for (let off = 0; off + lengths[gi] <= limit; off += step) {
      if (last && !someoneAtStart && off > 0) break
      if (line(gi, 0, start + off, null, someoneAtStart || off === 0)) return true
      if (budget <= 0) return false
    }
    return false
  }

  function line(gi, li, t, prev, someoneAtStart) {
    const g = guests[gi]
    if (li === g.lines.length) return guest(gi + 1, someoneAtStart)
    const l = g.lines[li]
    const iv = { start: t, end: t + l.duration }
    for (const techId of candidatesFor(day, l, prev)) {
      if (--budget <= 0) return false
      if (!techFree(day, techId, iv, tentative)) continue
      tentative.push({ techId, ...iv })
      out.push({ gi, li, techId, start: iv.start, end: iv.end, requested: Boolean(l.techId) })
      if (line(gi, li + 1, iv.end, techId, someoneAtStart)) return true
      tentative.pop()
      out.pop()
    }
    return false
  }

  return guest(0, false) ? out : null
}

/**
 * All start times (minutes) on this day that work for the whole booking.
 * interval: slot step in minutes. earliest: first allowed minute (min notice).
 */
export function findStartTimes(day, guests, { interval = 15, earliest = 0, maxStay = 0 } = {}) {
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

  const longest = Math.max(...guests.map(g => (g.offset ?? 0) + guestMinutes(g)))
  const first = Math.ceil(Math.max(lo, earliest) / interval) * interval
  const out = []
  for (let start = first; start + longest <= hi; start += interval) {
    if (assignAt(day, guests, start, { maxStay, step: interval })) out.push(start)
  }
  return out
}
