// Commission basis: does a discount reduce what a tech is paid?
//  'before' (default): commission on the full service price, the discount comes out of the owner's share only.
//  'after': commission on what the client actually paid for the service, i.e. the line's share of the discount is deducted first.
// Example: $100 service, 10% off, 50% commission: before = $50, after = $45.
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export const COMMISSION_BASES = ['before', 'after']
export const commissionBasis = settings => (settings?.commission_basis === 'after' ? 'after' : 'before')

/**
 * lines: [{ price, catalogPrice }]; discount = total pre-tax discount on the slip (staff discount + loyalty credits + promo).
 * Returns the commission base for each line, in order.
 */
export function commissionBases(lines, discount, basis) {
  const price = l => Number(l.price) || 0
  if (basis !== 'after') return lines.map(l => (Number(l.catalogPrice) > 0 ? r2(l.catalogPrice) : r2(price(l))))
  const subtotal = lines.reduce((s, l) => s + price(l), 0)
  const off = Math.min(Math.max(Number(discount) || 0, 0), subtotal)
  return lines.map(l => (subtotal > 0 ? r2(Math.max(price(l) - off * price(l) / subtotal, 0)) : 0))
}

export const commissionOf = (base, pct) => r2(base * (Number(pct) || 0))
