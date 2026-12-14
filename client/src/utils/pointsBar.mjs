// Loyalty progress bar shown to clients wherever a booking's credits appear (PointsCard on /book pages,
// the claim card in booking emails). Pure, shared with the API.
//   earned  = credits already in the account (solid part)
//   pending = credits the booking(s) should add when paid (striped part)
//   goal    = the owner's reward goal (Admin -> Loyalty); the full bar. 0 = no bar.

const whole = n => Math.max(0, Math.floor(Number(n) || 0))

/** Credits a booking earns: floor(pre-tax service subtotal / spend per credit), same rule as checkout. */
export function creditsFor(subtotal, spend) {
  return spend > 0 ? whole((Number(subtotal) || 0) / spend) : 0
}

/** Sum of credits still to come from upcoming bookings (account-me's `upcoming`, each with a subtotal). */
export function pendingCredits(bookings, spend) {
  return (bookings ?? []).reduce((s, b) => s + creditsFor(b?.subtotal, spend), 0)
}

/** Widths (percent of the goal) of the solid and striped parts, plus the totals the text needs. */
export function pointsBar({ earned = 0, pending = 0, goal = 0 } = {}) {
  const e = whole(earned)
  const p = whole(pending)
  const g = whole(goal)
  const after = e + p
  if (!g) return { earned: e, pending: p, goal: 0, after, left: 0, earnedPct: 0, pendingPct: 0, reached: false }
  const earnedPct = Math.min(100, (e / g) * 100)
  const pendingPct = Math.min(100, (after / g) * 100) - earnedPct
  return { earned: e, pending: p, goal: g, after, left: Math.max(0, g - after), earnedPct, pendingPct, reached: after >= g }
}

/** "$25 off" for the goal, or '' when credits have no $ value set. */
export function rewardText(goal, value) {
  const v = Number(value) || 0
  if (!(goal > 0) || !(v > 0)) return ''
  return `$${(goal * v).toFixed(2).replace(/\.00$/, '')} off`
}

/**
 * The sentence under the bar. `when` names the visit(s) the pending credits come from,
 * e.g. "your Dec 15 visit", "your next 2 visits", "this visit".
 */
export function pointsMessage({ earned = 0, pending = 0, goal = 0, value = 0, when = 'this visit' } = {}) {
  const b = pointsBar({ earned, pending, goal })
  const reward = rewardText(b.goal, value) || 'your reward'
  if (b.pending > 0) {
    const head = `After ${when} you'll have ${b.after}`
    if (!b.goal) return `${head}.`
    if (b.reached) return `${head}, enough for ${reward}.`
    return `${head}, just ${b.left} from ${reward}.`
  }
  if (!b.goal) return ''
  if (b.earned >= b.goal) return `Goal reached: ${reward}. Just ask at checkout.`
  return `${b.goal - b.earned} more to ${reward}.`
}
