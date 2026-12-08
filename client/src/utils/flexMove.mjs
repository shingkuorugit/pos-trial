// ─────────────────────────────────────────────────────────────────────────────
// "Any professional" bookings are flexible — pure, shared by the booking API and the staff app.
//
// A client who picks "Any" books a TIME SLOT, not a person. Their services are saved with the tech
// who happened to get them (shown as "Tech A (Any)") plus `appointment_items.flexible = true`.
// While the visit has not started (status booked / pending, not yet checked in) the engine may move
// such a booking to another qualified tech who is free for the same time, so that a later client who
// wants that specific tech still finds the slot open, and so the calendar stays packed tightly.
//
// Day shape (see availability.mjs buildDay): day.byTech.get(techId).taken = [{ start, end, kind,
//   flex?: { group, itemId, serviceId, addon, apptId } }]. An entry has `flex` only for a movable
// booking; everything else (specific-tech bookings, blocked time, checked-in visits) never moves.
// A flexible "group" = one guest's services on one tech; it always moves as a whole.
// ─────────────────────────────────────────────────────────────────────────────
import { notHereYet } from './waitTime.mjs'

const clash = (a, b, gap) => a.start < b.end + gap && b.start < a.end + gap
const gapOf = (day, b) => (b.kind === 'appt' ? day.cleanup : 0)

/**
 * How many minutes would be left idle around [start, end) on this tech's day: the gap before it
 * (back to the previous booking + cleanup, or the shift start) plus the gap after it. Smaller =
 * the new booking sits snugly against others. 9999 when it doesn't fit a shift.
 */
export function tightness(day, techId, start, end, extra = []) {
  const ctx = day.byTech.get(techId)
  const shift = ctx?.shifts.find(s => start >= s.start && end <= s.end)
  if (!shift) return 9999
  let before = shift.start, after = shift.end
  for (const b of [...ctx.taken, ...extra]) {
    const g = b.kind === 'appt' || b.kind == null ? day.cleanup : 0
    if (b.end + g <= start) before = Math.max(before, b.end + g)
    if (b.start - g >= end) after = Math.min(after, b.start - g)
  }
  return (start - before) + (after - end)
}

/** The booked entries on a tech that clash with [iv.start, iv.end). */
export function blockersOf(day, techId, iv) {
  const ctx = day.byTech.get(techId)
  return (ctx?.taken ?? []).filter(b => clash(b, iv, gapOf(day, b)))
}

/** Every entry of the same flexible group on this tech's day. */
function groupEntries(day, techId, group) {
  return (day.byTech.get(techId)?.taken ?? []).filter(b => b.flex?.group === group)
}

/**
 * Can the bookings in the way of [iv] on `techId` all be moved to other techs?
 * Returns the moves [{ group, itemIds, from, to, start, end }] (empty array = nothing in the way),
 * or null when something can't move (a fixed booking, blocked time, or nobody else is free).
 * `tentative` = services of the booking being placed [{ techId, start, end, gi }] (they take room too);
 * `planned` = moves already decided in this pass.
 */
export function relocate(day, techId, iv, tentative = [], planned = []) {
  const blockers = blockersOf(day, techId, iv)
  const moves = []
  const done = new Set()
  for (const b of blockers) {
    if (!b.flex) return null
    if (planned.some(p => p.group === b.flex.group) || done.has(b.flex.group)) continue
    done.add(b.flex.group)
    const entries = groupEntries(day, techId, b.flex.group)
    const unit = {
      start: Math.min(...entries.map(e => e.start)), end: Math.max(...entries.map(e => e.end)),
      needs: entries.filter(e => !e.flex.addon).map(e => e.flex.serviceId),
    }
    const all = [...planned, ...moves]
    const options = day.techs.map(t => t.id).filter(y => {
      if (y === techId) return false
      const ctx = day.byTech.get(y)
      if (!ctx) return false
      if (!unit.needs.every(sid => day.qualified.has(`${y}:${sid}`))) return false
      if (!ctx.shifts.some(s => unit.start >= s.start && unit.end <= s.end)) return false
      if (notHereYet(day, y, unit.start)) return false
      if (ctx.taken.some(x => clash(x, unit, gapOf(day, x)) && x.flex?.group !== b.flex.group)) return false
      if (tentative.some(x => x.techId === y && clash(x, unit, day.cleanup))) return false
      if (all.some(p => p.to === y && clash(p, unit, day.cleanup))) return false
      return true
    })
    if (!options.length) return null
    // Snug spot first; the tech with the least commission so far breaks a tie (fairness is the tie-break).
    const score = y => Math.floor(tightness(day, y, unit.start, unit.end, all.filter(p => p.to === y)) / 15)
    options.sort((p, q) => score(p) - score(q) || (day.byTech.get(p).commission - day.byTech.get(q).commission))
    moves.push({ group: b.flex.group, apptId: b.flex.apptId ?? null, itemIds: entries.map(e => e.flex.itemId), from: techId, to: options[0], start: unit.start, end: unit.end })
  }
  return moves
}

/**
 * Make room for a set of placements [{ techId, start, end, gi }] (what assignAt decided): returns the list
 * of moves, in order, and applies them to `day` so later checks see the new picture. null if impossible.
 */
export function planMoves(day, placements) {
  const all = []
  const placed = []
  for (const p of [...placements].sort((a, b) => a.start - b.start)) {
    const mv = relocate(day, p.techId, p, placed, all)
    if (mv == null) return null
    for (const m of mv) {
      const from = day.byTech.get(m.from), to = day.byTech.get(m.to)
      const moved = from.taken.filter(e => e.flex?.group === m.group)
      from.taken = from.taken.filter(e => e.flex?.group !== m.group)
      to.taken = [...to.taken, ...moved]
      all.push(m)
    }
    placed.push(p)
  }
  return all
}
