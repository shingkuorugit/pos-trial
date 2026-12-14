// Online promo builder (Clients -> Email clients): defaults, checks and the payload the server's `start` action takes.
// Both checkboxes start OFF: a promo never stacks with loyalty credits and is never redeemable at the front desk unless the owner ticks it.
export const EMPTY_PROMO = { name: '', type: 'percent', value: '', categories: [], days: '14', stack: false, desk: false }

export function promoProblem(p, t) {
  if (!p.name.trim()) return t.pr_needName
  const v = parseFloat(p.value)
  if (!(v > 0) || (p.type === 'percent' && v > 100)) return t.pr_needValue
  return ''
}

export function promoPayload(p) {
  return {
    name: p.name.trim(), discountType: p.type, discountValue: parseFloat(p.value) || 0, categories: p.categories,
    validDays: parseInt(p.days, 10) || 14, allowLoyaltyStack: p.stack, allowFrontDesk: p.desk,
  }
}
