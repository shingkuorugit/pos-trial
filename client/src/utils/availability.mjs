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
//    OR, when the owner picks "Accumulated wait time Minus service time"
//    (day.mode = 'wait_time', see utils/waitTime.mjs): the qualified free tech
//    with the most wait time at that start, ties rotating daily by name.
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
import { relocate, blockersOf, tightness } from './flexMove.mjs'
import { SUGGEST_WAIT, suggestModeOf, turnMinutes, waitMinutes, tieRanks, notHereYet, ROTATION_DEFAULTS } from './waitTime.mjs'

/**
 * @param {object} day
 *   techs:      [{ id, commission_pct }] techs that can be booked online
 *   qualified:  Set of `${techId}:${serviceId}`
 *   shiftData:  { patterns, overrides, timeOff }
 *   busy:       Map techId → [{ start, end, kind: 'appt'|'block' }] minutes already taken
 *   commission: Map techId → $ commission already earned/booked that date
 *   cleanup:    minutes between clients
 *   date:       'YYYY-MM-DD'
 *   mode:       'fair_share' (default) | 'wait_time'
 *   turns:      Map techId → [{ start, minutes }] services that cost wait time (wait_time mode)
 *   checkins:   Map techId → check-in minute that date (Today page; wait_time mode)
 *   now:        current salon minute when `date` is today, else null
 *   rotation:   options from rotationOptionsOf() (Admin → Settings → Turn rotation)
 * @returns per-tech context for that date
 */
export function buildDay({ techs, qualified, shiftData, busy, commission = new Map(), cleanup = 0, date, mode, turns = new Map(), checkins = new Map(), now = null, rotation = ROTATION_DEFAULTS, flex = false, overrun = 0 }) {
  const byTech = new Map()
  for (const t of techs) {
    const shifts = shiftsForDate(shiftData, t.id, date).shifts
      .map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
    // Flexible "any" bookings (utils/flexMove.mjs) only count as movable when the owner's switch is on
    const taken = (busy.get(t.id) ?? []).map(b => (b.flex && !flex ? { start: b.start, end: b.end, kind: b.kind } : b))
    const load = taken.reduce((s, b) => s + (b.end - b.start), 0)
    byTech.set(t.id, { shifts, taken, load, commission: commission.get(t.id) ?? 0, pct: Number(t.commission_pct) || 0, turns: turns.get(t.id) ?? [], checkin: checkins.get(t.id) ?? null })
  }
  const m = suggestModeOf(mode)
  return {
    date, techs, qualified, byTech, cleanup: Math.max(0, cleanup), mode: m, flex: Boolean(flex),
    // Staff screens only: minutes a service may run past the end of a shift (a tech can take a late client).
    // Always 0 for the online booking API, so clients can never book past a shift.
    overrun: Math.max(0, Number(overrun) || 0),
    tieRank: tieRanks(techs, date, checkins),
    // Check-ins only matter in wait-time mode
    checkins: m === SUGGEST_WAIT ? checkins : new Map(), now: m === SUGGEST_WAIT ? now : null,
    rotation: { ...ROTATION_DEFAULTS, ...rotation },
  }
}

/** Two intervals clash if they overlap or sit closer together than `gap` minutes. */
function clash(a, b, gap) {
  return a.start < b.end + gap && b.start < a.end + gap
}

/** iv: { start, end, gi }. tentative: services already placed for this booking. */
export function techFree(day, techId, iv, tentative) {
  const ctx = day.byTech.get(techId)
  if (!ctx) return false
  if (!ctx.shifts.some(s => iv.start >= s.start && iv.end <= s.end + (day.overrun || 0))) return false
  if (notHereYet(day, techId, iv.start)) return false
  // A flexible "any" booking in the way doesn't block: it can be moved to another free tech (flexMove.mjs)
  if (ctx.taken.some(b => clash(b, iv, b.kind === 'appt' ? day.cleanup : 0)) && !(day.flex && relocate(day, techId, iv, tentative))) return false
  if (tentative.some(x => x.techId === techId && clash(x, iv, x.gi === iv.gi ? 0 : day.cleanup))) return false
  return true
}

/** A tech's wait time at `at`, counting services this booking already gives them. */
export function waitAt(day, techId, at, tentative = []) {
  const ctx = day.byTech.get(techId)
  if (!ctx) return -Infinity
  const extra = tentative.reduce((s, x) => s + (x.techId === techId && x.start <= at ? (x.minutes ?? 0) : 0), 0)
  const blocks = ctx.taken.filter(b => b.kind === 'block')
  return waitMinutes({ ...ctx, blocks }, at, day.rotation ?? ROTATION_DEFAULTS) - extra
}

/**
 * Qualified techs for a line: the requested tech; or for "any" — the tech who did
 * this guest's previous service first, then least commission today (counting what
 * this booking already gives them), then least booked time.
 * Wait-time mode: after the previous-service tech, the most wait time at `at`,
 * then the day's tie rotation.
 */
function candidatesFor(day, line, prev, tentative, at = 0) {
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
  const ids = day.techs.map(t => t.id).filter(id => day.qualified.has(`${id}:${line.serviceId}`))
  if (day.mode === SUGGEST_WAIT) {
    const wait = new Map(ids.map(id => [id, waitAt(day, id, at, tentative)]))
    return ids.sort((a, b) =>
      (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
      wait.get(b) - wait.get(a) ||
      (day.tieRank.get(a) ?? 0) - (day.tieRank.get(b) ?? 0))
  }
  if (day.flex && line.duration) {
    // Flexible mode: fill the calendar tightly first (techs nobody has to be moved for, then the snuggest fit);
    // the least commission only breaks a tie, in 15-minute steps of "snugness".
    const iv = { start: at, end: at + line.duration }
    const mine = id => tentative.filter(x => x.techId === id)
    const snug = id => Math.floor(tightness(day, id, iv.start, iv.end, mine(id)) / 15)
    const moves = id => blockersOf(day, id, iv).length
    return ids.sort((a, b) =>
      (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
      (moves(a) ? 1 : 0) - (moves(b) ? 1 : 0) ||
      snug(a) - snug(b) ||
      score(a) - score(b) ||
      (day.byTech.get(a)?.load ?? 0) - (day.byTech.get(b)?.load ?? 0))
  }
  return ids
    .sort((a, b) =>
      (b === prev ? 1 : 0) - (a === prev ? 1 : 0) ||
      score(a) - score(b) ||
      (day.byTech.get(a)?.load ?? 0) - (day.byTech.get(b)?.load ?? 0))
}

function place(day, techId, l, iv) {
  const requested = Boolean(l.techId || l.requested)
  return {
    techId, start: iv.start, end: iv.end, gi: iv.gi,
    commission: (Number(l.price) || 0) * (day.byTech.get(techId)?.pct ?? 0),
    minutes: turnMinutes(iv.end - iv.start, requested, day.rotation?.requestPct),
  }
}

/**
 * Staff fair-share suggestion for one service line: the qualified tech who is
 * working, free for [start, end) (with cleanup) and has the least commission
 * that day. `others`: lines already on the form [{ techId, start, end, gi, price }].
 */
export function suggestTech(day, { serviceId, price = 0, start, end, gi = 0 }, others = []) {
  const tentative = others.filter(o => o.techId).map(o => place(day, o.techId, { price: o.price, requested: o.requested }, o))
  const iv = { start, end, gi }
  return candidatesFor(day, { serviceId, techId: null }, null, tentative, start).find(id => techFree(day, id, iv, tentative)) ?? null
}

/**
 * The turn line at minute `at` (Today page, wait-time mode), regardless of service:
 * every tech in line order (most wait time first, then the tie order), with
 * whether they could take a client right now. `wait` is for ordering only —
 * screens don't show it. A tech whose next booking starts within rotation.bookedSoonMin
 * minutes isn't free (`bookedAt`) but keeps their place in line.
 * Returns [{ techId, free, here, onShift, busyUntil, busyKind, bookedAt }].
 */
export function lineOrder(day, at) {
  return day.techs.map(t => {
    const ctx = day.byTech.get(t.id)
    const onShift = ctx.shifts.some(s => at >= s.start && at < s.end)
    const here = !notHereYet(day, t.id, at)
    const busy = ctx.taken
      .filter(b => b.start <= at && at < b.end + (b.kind === 'appt' ? day.cleanup : 0))
      .sort((a, b) => b.end - a.end)[0] ?? null
    const soon = busy ? null : ctx.taken
      .filter(b => b.kind === 'appt' && b.start > at && b.start - at < (day.rotation?.bookedSoonMin ?? ROTATION_DEFAULTS.bookedSoonMin))
      .sort((a, b) => a.start - b.start)[0] ?? null
    return {
      techId: t.id, onShift, here, free: onShift && here && !busy && !soon,
      busyUntil: busy ? busy.end : null, busyKind: busy?.kind ?? null, bookedAt: soon ? soon.start : null,
      wait: waitAt(day, t.id, at), rank: day.tieRank.get(t.id) ?? 999,
    }
  }).sort((a, b) => b.wait - a.wait || a.rank - b.rank)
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
  const rank = new Map(candidatesFor(day, { serviceId, techId: null }, null, [], start).map((id, i) => [id, i]))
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
    for (const techId of candidatesFor(day, s.line, prev, tentative, s.start)) {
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
    for (const techId of candidatesFor(day, l, prev, tentative, iv.start)) {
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
  // A start must be inside a shift; with staff overrun the service itself may finish up to `overrun` minutes later
  const over = day.overrun || 0
  for (let t = Math.ceil(Math.max(lo, earliest) / interval) * interval; t < hi && t + longest <= hi + over; t += interval) candidates.add(t)
  for (const t of extra) if (t >= earliest && t >= lo && t < hi && t + longest <= hi + over) candidates.add(t)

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
