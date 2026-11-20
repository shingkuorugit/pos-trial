// ─────────────────────────────────────────────────────────────────────────────
// Online-booking availability engine — pure functions, no database access.
// Runs on the server (api/_lib/booking.mjs). Times are salon-local minutes.
//
// Rules:
//  • One guest's services run back to back, in the order chosen.
//  • Guests in a group all start at the same time (different techs) — unless the
//    group says it can take turns (maxStay), then guests may start later, one
//    after another, as long as the whole visit fits within maxStay minutes.
//  • A guest may also carry a fixed `offset` (minutes after the start) — used
//    when rescheduling so a staggered booking keeps its shape.
//  • A service must fit entirely inside one of the tech's shifts that day,
//    and not overlap any booking or blocked time.
//  • Cleanup: a tech gets `cleanup` minutes between two different clients
//    (not between services for the same person, and not around blocked time).
//  • "Any available" (fair share): keeps the tech already doing that guest's
//    previous service, otherwise picks the qualified free tech with the LEAST
//    COMMISSION that day (earned on slips + expected from bookings), then the
//    least booked time.
//  • Start times offered: the regular interval grid, plus the moment each
//    tech becomes free after a booking + cleanup (e.g. 11:05), so the cleanup
//    doesn't waste a whole interval.
//  • A group's requested techs don't all have to free up at the exact same
//    instant: findStartTimes always allows a bit of stagger internally (the
//    caller upgrades maxStay for this — see validMaxStay in booking.mjs) so a
//    near-miss (e.g. one tech free 10 minutes later) still turns up as an
//    option, tagged with its spread, instead of the day looking fully booked.
// ─────────────────────────────────────────────────────────────────────────────
import { shiftsForDate, toMinutes } from './schedule.mjs'

/**
 * @param {object} day
 *   techs:      [{ id, commission_pct }] techs that can be booked online
 *   qualified:  Set of `${techId}:${serviceId}`
 *   shiftData:  { patterns, overrides, timeOff }
 *   busy:       Map techId → [{ start, end, kind: 'appt'|'block' }] minutes already taken
 *   commission: Map techId → $ commission already earned/booked that date
 *   cleanup:    minutes between clients
 *   date:       'YYYY-MM-DD'
 * @returns per-tech context for that date
 */
export function buildDay({ techs, qualified, shiftData, busy, commission = new Map(), cleanup = 0, date }) {
  const byTech = new Map()
  for (const t of techs) {
    const shifts = shiftsForDate(shiftData, t.id, date).shifts
      .map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
    const taken = busy.get(t.id) ?? []
    const load = taken.reduce((s, b) => s + (b.end - b.start), 0)
    byTech.set(t.id, { shifts, taken, load, commission: commission.get(t.id) ?? 0, pct: Number(t.commission_pct) || 0 })
  }
  return { date, techs, qualified, byTech, cleanup: Math.max(0, cleanup) }
}

/** Two intervals clash if they overlap or sit closer together than `gap` minutes. */
function clash(a, b, gap) {
  return a.start < b.end + gap && b.start < a.end + gap
}

/** iv: { start, end, gi }. tentative: services already placed for this booking. */
function techFree(day, techId, iv, tentative) {
  const ctx = day.byTech.get(techId)
  if (!ctx) return false
  if (!ctx.shifts.some(s => iv.start >= s.start && iv.end <= s.end)) return false
  if (ctx.taken.some(b => clash(b, iv, b.kind === 'appt' ? day.cleanup : 0))) return false
  if (tentative.some(x => x.techId === techId && clash(x, iv, x.gi === iv.gi ? 0 : day.cleanup))) return false
  return true
}

/**
 * Qualified techs for a line: the requested tech; or for "any" — the tech who did
 * this guest's previous service first, then least commission today (counting what
 * this booking already gives them), then least booked time.
 */
function candidatesFor(day, line, prev, tentative) {
  // An add-on is always done by the same tech as the service before it (its main),
  // so it inherits that tech and skips the per-service tech_services check.
  if (line.isAddon) {
    if (prev) return [prev]
    if (line.techId) return [line.techId]
  }
  if (line.techId) return day.qualified.has(`${line.techId}:${line.serviceId}`) ? [line.techId] : []
  const score = id => {
    const ctx = day.byTech.get(id)
    const extra = tentative.reduce((s, x) => s + (x.techId === id ? x.commission : 0), 0)
    return (ctx?.commission ?? 0) + extra
  }
  return day.techs.map(t => t.id)
    .filter(id => day.qualified.has(`${id}:${line.serviceId}`))
    .sort((a, b) =>
      (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
      score(a) - score(b) ||
      (day.byTech.get(a)?.load ?? 0) - (day.byTech.get(b)?.load ?? 0))
}

function place(day, techId, l, iv) {
  return { techId, start: iv.start, end: iv.end, gi: iv.gi, commission: (Number(l.price) || 0) * (day.byTech.get(techId)?.pct ?? 0) }
}

/**
 * Staff fair-share suggestion for one service line: the qualified tech who is
 * working, free for [start, end) (with cleanup) and has the least commission
 * that day. `others`: lines already on the form [{ techId, start, end, gi, price }].
 */
export function suggestTech(day, { serviceId, price = 0, start, end, gi = 0 }, others = []) {
  const tentative = others.filter(o => o.techId).map(o => place(day, o.techId, { price: o.price }, o))
  const iv = { start, end, gi }
  return candidatesFor(day, { serviceId, techId: null }, null, tentative).find(id => techFree(day, id, iv, tentative)) ?? null
}

/**
 * Walk-in board: every tech's situation for one service starting at `start`.
 * Returns [{ techId, free, reason: null|'busy'|'short'|'untrained'|'off', freeUntil, nextFree }]
 * — free techs first in fair-share order (least commission today), then busy
 * techs by who frees up soonest. `nextFree` = the next start (within 3 hours)
 * where the service fits for that tech.
 */
export function techsForWalkIn(day, { serviceId, start, end }) {
  const len = end - start
  const gap = b => (b.kind === 'appt' ? day.cleanup : 0)
  const rank = new Map(candidatesFor(day, { serviceId, techId: null }, null, []).map((id, i) => [id, i]))
  const fits = (id, s) => techFree(day, id, { start: s, end: s + len, gi: 0 }, [])
  const rows = day.techs.map(t => {
    const ctx = day.byTech.get(t.id)
    const trained = day.qualified.has(`${t.id}:${serviceId}`)
    const shift = ctx.shifts.find(s => start >= s.start && start < s.end)
    const free = trained && fits(t.id, start)
    let freeUntil = null
    if (shift) {
      const next = ctx.taken.filter(b => b.start >= start).map(b => b.start - gap(b))
      freeUntil = Math.min(shift.end, ...next)
    }
    let nextFree = null
    if (trained && !free) {
      // Candidate starts: the end of each booking (+ cleanup) and each shift start, within 3 hours
      const cands = [...ctx.taken.map(b => b.end + gap(b)), ...ctx.shifts.map(s => s.start)]
        .filter(s => s > start && s <= start + 180).sort((a, b) => a - b)
      nextFree = cands.find(s => fits(t.id, s)) ?? null
    }
    const busyNow = Boolean(shift) && ctx.taken.some(b => b.start <= start && b.end + gap(b) > start)
    const reason = free ? null : !trained ? 'untrained' : !shift && nextFree == null ? 'off' : busyNow ? 'busy' : shift ? 'short' : 'off'
    return { techId: t.id, free, reason, freeUntil, nextFree, rank: rank.get(t.id) ?? 999 }
  })
  const order = { busy: 0, short: 1, off: 2, untrained: 3 }
  return rows.sort((a, b) =>
    Number(b.free) - Number(a.free) ||
    (a.free ? a.rank - b.rank : 0) ||
    (a.nextFree ?? 9999) - (b.nextFree ?? 9999) ||
    (order[a.reason] ?? 9) - (order[b.reason] ?? 9) ||
    a.rank - b.rank)
}

const guestMinutes = g => g.lines.reduce((s, l) => s + l.duration, 0)

/** Lay out every service for a given start time (guests start together, plus any fixed offset). */
function layout(guests, start) {
  const slots = []
  guests.forEach((g, gi) => {
    let t = start + (g.offset ?? 0)
    g.lines.forEach((l, li) => {
      slots.push({ gi, li, line: l, start: t, end: t + l.duration })
      t += l.duration
    })
  })
  return slots
}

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
  // Specific techs first (no choice), then "any" ones in order.
  const order = [...slots.keys()].sort((a, b) => (slots[a].line.techId ? 0 : 1) - (slots[b].line.techId ? 0 : 1))
  const chosen = new Array(slots.length)
  const tentative = []

  function dfs(k) {
    if (k === order.length) return true
    const idx = order[k]
    const s = slots[idx]
    const prevIdx = s.li > 0 ? slots.findIndex(x => x.gi === s.gi && x.li === s.li - 1) : -1
    const prev = prevIdx >= 0 ? chosen[prevIdx] : null
    for (const techId of candidatesFor(day, s.line, prev, tentative)) {
      if (!techFree(day, techId, s, tentative)) continue
      chosen[idx] = techId
      tentative.push(place(day, techId, s.line, s))
      if (dfs(k + 1)) return true
      tentative.pop()
      chosen[idx] = undefined
    }
    return false
  }

  if (!dfs(0)) return null
  return slots.map((s, i) => ({ gi: s.gi, li: s.li, techId: chosen[i], start: s.start, end: s.end, requested: Boolean(s.line.techId) }))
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
    for (const off of offsets(gi)) {
      if (last && !someoneAtStart && off > 0) break
      if (line(gi, 0, start + off, null, someoneAtStart || off === 0)) return true
      if (budget <= 0) return false
    }
    return false
  }

  // Grid offsets, plus "right after an earlier guest finishes + cleanup" so
  // turns line up tightly instead of waiting for the next grid step.
  function offsets(gi) {
    const set = new Set()
    for (let off = 0; off + lengths[gi] <= limit; off += step) set.add(off)
    for (const x of tentative) {
      const off = x.end + day.cleanup - start
      if (off > 0 && off + lengths[gi] <= limit) set.add(off)
    }
    return [...set].sort((a, b) => a - b)
  }

  function line(gi, li, t, prev, someoneAtStart) {
    const g = guests[gi]
    if (li === g.lines.length) return guest(gi + 1, someoneAtStart)
    const l = g.lines[li]
    const iv = { start: t, end: t + l.duration, gi }
    for (const techId of candidatesFor(day, l, prev, tentative)) {
      if (--budget <= 0) return false
      if (!techFree(day, techId, iv, tentative)) continue
      tentative.push(place(day, techId, l, iv))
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
 * All start times on this day that work for the whole booking, as
 * [{ start, spread }] — `spread` is how many minutes apart the latest guest's
 * own start ends up from the earliest (0 = everyone starts together; a small
 * caller-upgraded maxStay — see validMaxStay in booking.mjs — lets a near-miss
 * still turn up here instead of the day coming back empty).
 * interval: slot step in minutes. earliest: first allowed minute (min notice).
 */
export function findStartTimes(day, guests, { interval = 15, earliest = 0, maxStay = 0 } = {}) {
  const relevant = new Set()
  for (const g of guests) for (const l of g.lines) {
    if (l.techId) relevant.add(l.techId)
    else day.techs.forEach(t => { if (day.qualified.has(`${t.id}:${l.serviceId}`)) relevant.add(t.id) })
  }
  let lo = Infinity, hi = -Infinity
  const extra = new Set()
  for (const id of relevant) {
    const ctx = day.byTech.get(id)
    for (const s of ctx?.shifts ?? []) { lo = Math.min(lo, s.start); hi = Math.max(hi, s.end); extra.add(s.start) }
    // The moment this tech is free again after each booking (plus cleanup) or block
    for (const b of ctx?.taken ?? []) extra.add(b.end + (b.kind === 'appt' ? day.cleanup : 0))
  }
  if (lo === Infinity) return []

  const longest = Math.max(...guests.map(g => (g.offset ?? 0) + guestMinutes(g)))
  const candidates = new Set()
  for (let t = Math.ceil(Math.max(lo, earliest) / interval) * interval; t + longest <= hi; t += interval) candidates.add(t)
  for (const t of extra) if (t >= earliest && t >= lo && t + longest <= hi) candidates.add(t)

  const out = []
  for (const start of [...candidates].sort((a, b) => a - b)) {
    const assignment = assignAt(day, guests, start, { maxStay, step: interval })
    if (assignment) out.push({ start, spread: spreadOf(assignment) })
  }
  return out
}

/** Minutes between the earliest and latest guest's own start, in this assignment
 * (0 = everyone starts together). Each guest's start is the earliest of their lines. */
function spreadOf(assignment) {
  const startByGuest = new Map()
  for (const a of assignment) {
    const cur = startByGuest.get(a.gi)
    if (cur === undefined || a.start < cur) startByGuest.set(a.gi, a.start)
  }
  const starts = [...startByGuest.values()]
  return Math.max(...starts) - Math.min(...starts)
}
