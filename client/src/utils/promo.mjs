// Online promos: the discount maths, shared by the booking API, the booking page and checkout (pure).
// promo = { discountType: 'percent' | 'amount', discountValue, categories: string[] (empty = every service) }
// lines = [{ category, price }]. Discount applies to the matching lines' price, before tax.
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export const promoMatches = (promo, line) => !promo?.categories?.length || promo.categories.includes(line?.category)

/** Total $ off for these lines (0 when nothing matches). A $ promo never exceeds the matching services' price. */
export function promoDiscount(promo, lines) {
  if (!promo) return 0
  const base = lines.filter(l => promoMatches(promo, l)).reduce((s, l) => s + (Number(l.price) || 0), 0)
  if (base <= 0) return 0
  const v = Number(promo.discountValue) || 0
  const off = promo.discountType === 'percent' ? base * Math.min(v, 100) / 100 : Math.min(v, base)
  return r2(off)
}

/** Short label for the owner and the client: "20% off Manicure, Pedicure" / "$10 off any service". */
export function promoLabel(promo) {
  const v = Number(promo.discountValue) || 0
  const amt = promo.discountType === 'percent' ? `${v}%` : `$${v % 1 ? v.toFixed(2) : v}`
  const cats = promo.categories?.length ? promo.categories.join(', ') : 'any service'
  return `${amt} off ${cats}`
}

/** Is a code usable right now? row = { expires_at, redeemed_at, appointment_id }. `appointmentId` = the booking that already holds it (reschedule). */
export function codeUsable(row, now = Date.now(), appointmentId = null) {
  if (!row || row.redeemed_at) return false
  if (Date.parse(row.expires_at) <= now) return false
  return !row.appointment_id || row.appointment_id === appointmentId
}
