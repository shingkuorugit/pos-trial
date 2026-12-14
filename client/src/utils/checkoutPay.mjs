import { commissionBases, commissionOf } from './commission.mjs'
import { discountReasonOf } from './checkoutCart.mjs'
// Pay-screen math for the walk-in checkout — pure, so it can be tested and so the
// saved slip always balances: Σ payment columns = slip.total + tips.
//
// A sale is paid by a list of `pays`, each covering part of the bill:
//   { method: 'cash'|'credit'|'debit'|'gift_card'|'etransfer', base, tip }
//     base  the part of the bill (before any card fee) this payment covers
//     tip   tip added on top (cash, credit, debit, e-transfer; gift cards take none).
//           Credit, debit and e-transfer tips are kept together as the sale's non-cash ("card") tips.
//           A cash tip is part of the cash handed over, so it is in payment_cash like the slip form.
//
// Same rules as the slip form (utils/calculations.js):
//   • tax on (subtotal − discount); tips are never taxed
//   • cash discount (cash_discount_pct) only when EVERY payment is cash
//   • credit card fee (credit_surcharge_*) on the credit amount incl. its tip;
//     'fixed' mode = one flat fee when any credit is used
//   • slip.total = service total + card fee − cash discount; surcharge_amount = fee − cash discount

export const PAY_METHODS = ['cash', 'credit', 'debit', 'gift_card', 'etransfer']
export const CARD_METHODS = ['credit', 'debit']
export const TIP_METHODS = ['cash', 'credit', 'debit', 'etransfer']
// Tips paid electronically (owner pays them out, like card tips) vs. cash tips handed over in cash.
export const ELECTRONIC_TIP_METHODS = ['credit', 'debit', 'etransfer']

const r2 = n => Math.round((Number(n) || 0) * 100) / 100

/**
 * Loyalty credits a client can spend on this sale: whole credits, never more than their balance and never
 * worth more than the bill before tax (subtotal minus the discount already given). value = $ per credit.
 */
export function maxCreditsFor({ balance, value, subtotal, discount = 0 }) {
  const v = Number(value) || 0
  const bal = Math.max(0, Math.floor(Number(balance) || 0))
  if (!(v > 0) || !bal) return 0
  const room = Math.max(0, r2(subtotal) - r2(discount))
  return Math.min(bal, Math.floor(room / v + 1e-9))
}

/** What n credits are worth in dollars. */
export const creditsWorth = (n, value) => r2((Math.floor(Number(n) || 0)) * (Number(value) || 0))

export function computeSale({ subtotal, discount = 0, taxRate = 0, settings = {}, pays = [], giftSale = 0 }) {
  // giftSale = a gift card being SOLD on this sale: money to collect, but no tax, no discount, no tip, no commission, and not revenue (slip.total stays the services only)
  const gift = r2(giftSale)
  const taxable = Math.max(r2(subtotal) - r2(discount), 0)
  const tax = r2(taxable * (Number(taxRate) || 0))
  const serviceTotal = r2(taxable + tax)

  const cashPct = Number(settings.cash_discount_pct) || 0
  const allCash = pays.length > 0 && pays.every(p => p.method === 'cash')
  const cashDiscount = allCash && cashPct > 0 ? r2(taxable * cashPct / 100) : 0

  const feeValue = Number(settings.credit_surcharge_value) || 0
  const feeMode = settings.credit_surcharge_mode === 'fixed' ? 'fixed' : 'percent'
  const creditBase = r2(pays.filter(p => p.method === 'credit').reduce((s, p) => s + r2(p.base) + r2(p.tip), 0))
  const cardFee = feeValue > 0 && creditBase > 0 ? (feeMode === 'fixed' ? r2(feeValue) : r2(creditBase * feeValue / 100)) : 0

  const cardTips = r2(pays.reduce((s, p) => s + (ELECTRONIC_TIP_METHODS.includes(p.method) ? r2(p.tip) : 0), 0))
  const cashTips = r2(pays.reduce((s, p) => s + (p.method === 'cash' ? r2(p.tip) : 0), 0))
  const tips = r2(cardTips + cashTips)
  const billDue = r2(serviceTotal - cashDiscount + gift)
  const paidBase = r2(pays.reduce((s, p) => s + r2(p.base), 0))
  const remaining = r2(billDue - paidBase)

  const payment = Object.fromEntries(PAY_METHODS.map(m => [m, 0]))
  for (const p of pays) payment[p.method] = r2(payment[p.method] + r2(p.base) + (TIP_METHODS.includes(p.method) ? r2(p.tip) : 0))
  payment.credit = r2(payment.credit + cardFee)

  const total = r2(serviceTotal + cardFee - cashDiscount)
  return {
    discount: r2(Math.min(r2(discount), r2(subtotal))), taxable, tax, serviceTotal, cashDiscount, cardFee, tips, cardTips, cashTips, billDue, remaining,
    total, surcharge: r2(cardFee - cashDiscount), grandTotal: r2(total + tips + gift), giftSale: gift, payment,
  }
}

/** What's left to pay if the rest were paid with `method` (cash may get the cash discount). */
export function dueWith(args, method) {
  return computeSale({ ...args, pays: [...(args.pays ?? []), { method, base: 0, tip: 0 }] }).remaining
}

/**
 * Split a card tip between the techs on the sale by the value of their services
 * (equal shares if every price is 0). The last tech gets the rounding remainder.
 * Returns { [techId]: amount }.
 */
export function splitTip(amount, lines) {
  const total = r2(amount)
  const techIds = [...new Set(lines.map(l => l.techId))]
  if (!(total > 0) || techIds.length === 0) return {}
  const value = id => r2(lines.filter(l => l.techId === id).reduce((s, l) => s + (Number(l.price) || 0), 0))
  const allValue = r2(techIds.reduce((s, id) => s + value(id), 0))
  const out = {}
  let left = total
  techIds.forEach((id, i) => {
    const share = i === techIds.length - 1 ? left
      : r2(allValue > 0 ? total * value(id) / allValue : total / techIds.length)
    out[id] = r2(share)
    left = r2(left - share)
  })
  return out
}

/**
 * Cash screen: the customer hands over `given`, part of it is a tip.
 * The bill comes first; a tip needs given >= cashDue + tip (otherwise tipOk = false).
 * Returns { base, tip, change, tipOk }.
 */
export function cashHandover({ given, tip = 0, cashDue }) {
  const g = r2(given), t = r2(tip), due = r2(cashDue)
  const tipOk = t === 0 || g >= r2(due + t)
  const base = Math.min(g, due)
  return { base, tip: tipOk ? t : 0, change: tipOk ? Math.max(0, r2(g - base - t)) : 0, tipOk }
}

/** Quick "cash from customer" amounts: exact, then the next round bills up. */
export function cashQuickAmounts(due) {
  const d = r2(due)
  if (!(d > 0)) return []
  const ups = [5, 10, 20, 50, 100].map(b => Math.ceil(d / b) * b)
  return [...new Set([d, ...ups])].filter(x => x >= d).sort((a, b) => a - b).slice(0, 5)
}

/**
 * The slip for db.addSlip. Commission follows the slip form: on the catalog
 * price when it has one (discounts/price changes don't cut a tech's commission),
 * otherwise on the price charged.
 */
export function buildSlip({ cart, techs, services, sale, tipByTech = {}, cashTipByTech = {}, taxRate, userId, date, giftCardNumber = null, discountReason = null, collectedBy = null, loyaltySpend = 0, creditsUsed = 0, creditsValue = 0, commissionBasis = 'before' }) {
  const creditAmt = creditsWorth(creditsUsed, creditsValue)
  const techOf = id => techs.find(t => t.id === id)
  const svcOf = id => services.find(s => s.id === id)
  const subtotal = cart.lines.reduce((s, l) => s + (Number(l.price) || 0), 0)
  const bases = commissionBases(cart.lines.map(l => ({ price: l.price, catalogPrice: svcOf(l.serviceId)?.price })), Math.min(sale.discount, r2(subtotal)), commissionBasis)
  const line_items = cart.lines.map((l, i) => {
    const tech = techOf(l.techId)
    const svc = svcOf(l.serviceId)
    const pct = Number(tech?.commission_pct) || 0
    const base = bases[i]
    return {
      id: l.id, techId: l.techId, techName: tech?.name ?? '', techCommissionPct: pct,
      serviceId: l.serviceId, serviceName: svc?.name ?? '', serviceCategory: svc?.category ?? '',
      price: r2(l.price), commission_base: base, commission_amount: commissionOf(base, pct),
      techRequested: !!l.requested,
    }
  })
  const tips = [...new Set([...Object.keys(tipByTech), ...Object.keys(cashTipByTech)])]
    .map(techId => ({ techId, techName: techOf(techId)?.name ?? '', cash_tip: r2(cashTipByTech[techId]), card_tip: r2(tipByTech[techId]) }))
    .filter(t => t.cash_tip > 0 || t.card_tip > 0)

  return {
    date, clientId: cart.client?.id ?? null, clientName: cart.client?.name || cart.customerName || cart.giftSale?.buyerName || 'Walk-in',
    created_by: userId, status: 'open', is_voided: false, commission_basis: commissionBasis,
    discount_amount: r2(Math.min(sale.discount - creditAmt, r2(subtotal))), discount_reason: sale.discount > 0 ? (discountReasonOf(cart) || discountReason) : null,
    payment_cash: sale.payment.cash, payment_credit: sale.payment.credit, payment_debit: sale.payment.debit,
    payment_gift_card: sale.payment.gift_card, payment_etransfer: sale.payment.etransfer,
    gift_card_number: sale.payment.gift_card > 0 ? giftCardNumber : null,
    tax_rate: Number(taxRate) || 0,
    subtotal: r2(subtotal),
    tax_amount: sale.tax, surcharge_amount: sale.surcharge, total: sale.total,
    // Who took the payment (staff PINs on): only sent when set, so saving works before migration 056
    ...(collectedBy ? { collected_by_tech_id: collectedBy.id, collected_by_name: collectedBy.name } : {}),
    // Loyalty (same rule as the slip form): floor(subtotal before discount / spend), only for a known client
    notes: null, referral_credits_used: creditAmt > 0 ? Math.floor(creditsUsed) : 0, referral_discount_amount: creditAmt,
    loyalty_credits_earned: loyaltySpend > 0 && cart.client?.id ? Math.floor(r2(subtotal) / loyaltySpend) : 0,
    gift_card_sales_total: r2(cart.giftSale?.amount), line_items, tips,
    // a gift card sold on this sale: the database makes the number when the slip is saved (db.addSlip)
    gift_card_sales: cart.giftSale?.amount > 0 ? [{ amount: r2(cart.giftSale.amount), buyer_name: cart.giftSale.buyerName || null, buyer_phone: cart.giftSale.buyerPhone || null, sold_by: collectedBy?.name || null }] : [],
  }
}
