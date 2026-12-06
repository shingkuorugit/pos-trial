// "Staff money review" (Activity page, owner only, optional): per login, what they sold, how many
// discounts they gave, lines sold below the menu price, and how their daily closes balanced.
// Pure so it can be tested. Slips are attributed to the login that created them (slips.created_by);
// on a salon with one shared front-desk login that is "the front desk", not a person.

const num = v => Number(v) || 0
const round = n => Math.round(n * 100) / 100

/**
 * @param slips   slips with line_items (price, service_id), subtotal, discount_amount, is_voided, created_by, date
 * @param closes  daily_closes rows (already limited to the dates shown)
 * @param names   { [userId]: name }
 * @param services service_catalog rows (id, price) — today's menu prices
 * @returns rows sorted by sales, biggest first
 */
export function staffReview({ slips = [], closes = [], names = {}, services = [] }) {
  const menu = new Map(services.map(s => [s.id, num(s.price)]))
  const rows = new Map()
  const row = id => {
    const key = id || 'unknown'
    if (!rows.has(key)) {
      rows.set(key, {
        userId: id || null, name: (id && names[id]) || 'Unknown login',
        slips: 0, subtotal: 0, discountTotal: 0, discountCount: 0, biggest: null,
        belowMenuLines: 0, belowMenuAmount: 0, closes: 0, closeVarianceNet: 0, closeVarianceAbs: 0,
      })
    }
    return rows.get(key)
  }

  for (const s of slips) {
    if (s.is_voided) continue
    const r = row(s.created_by)
    r.slips++
    r.subtotal += num(s.subtotal)
    const d = num(s.discount_amount)
    if (d > 0) {
      r.discountTotal += d
      r.discountCount++
      if (!r.biggest || d > r.biggest.amount) r.biggest = { amount: round(d), reason: s.discount_reason || '', date: s.date }
    }
    for (const li of s.line_items ?? []) {
      const m = menu.get(li.service_id)
      // Custom-price services have a menu price of 0: not a discount to flag
      if (m > 0 && num(li.price) < m - 0.005) { r.belowMenuLines++; r.belowMenuAmount += m - num(li.price) }
    }
  }

  for (const c of closes) {
    const r = row(c.closed_by)
    const v = ['cash', 'credit', 'debit', 'gift_card', 'etransfer'].map(k => num(c[`variance_${k}`]))
    r.closes++
    r.closeVarianceNet += v.reduce((a, b) => a + b, 0)
    r.closeVarianceAbs += v.reduce((a, b) => a + Math.abs(b), 0)
  }

  return [...rows.values()].map(r => ({
    ...r,
    subtotal: round(r.subtotal),
    discountTotal: round(r.discountTotal),
    discountPct: r.subtotal > 0 ? r.discountTotal / r.subtotal : 0,
    belowMenuAmount: round(r.belowMenuAmount),
    closeVarianceNet: round(r.closeVarianceNet),
    closeVarianceAbs: round(r.closeVarianceAbs),
  })).sort((a, b) => b.subtotal - a.subtotal)
}
