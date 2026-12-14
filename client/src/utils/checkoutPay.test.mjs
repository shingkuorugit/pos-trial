import test from 'node:test'
import assert from 'node:assert/strict'
import { computeSale, dueWith, splitTip, cashQuickAmounts, cashHandover, buildSlip } from './checkoutPay.mjs'

const S = { cash_discount_pct: 0, credit_surcharge_value: 0, credit_surcharge_mode: 'percent' }
const balanced = s => assert.equal(
  Math.round(Object.values(s.payment).reduce((a, b) => a + b, 0) * 100) / 100, s.grandTotal)

test('plain sale: tax and remaining', () => {
  const s = computeSale({ subtotal: 100, taxRate: 0.13, settings: S })
  assert.equal(s.total, 113)
  assert.equal(s.remaining, 113)
})

test('all cash gets the cash discount; mixed does not', () => {
  const settings = { ...S, cash_discount_pct: 5 }
  const cash = computeSale({ subtotal: 100, taxRate: 0.13, settings, pays: [{ method: 'cash', base: 108 }] })
  assert.equal(cash.cashDiscount, 5)
  assert.equal(cash.remaining, 0)
  assert.equal(cash.total, 108)
  balanced(cash)
  assert.equal(dueWith({ subtotal: 100, taxRate: 0.13, settings }, 'cash'), 108)
  assert.equal(dueWith({ subtotal: 100, taxRate: 0.13, settings }, 'debit'), 113)
  const mixed = computeSale({ subtotal: 100, taxRate: 0.13, settings, pays: [{ method: 'cash', base: 50 }, { method: 'debit', base: 63 }] })
  assert.equal(mixed.cashDiscount, 0)
  assert.equal(mixed.remaining, 0)
  balanced(mixed)
})

test('credit fee (percent) covers the credit part incl. tip; slip balances', () => {
  const settings = { ...S, credit_surcharge_value: 2 }
  const s = computeSale({ subtotal: 100, taxRate: 0.13, settings, pays: [{ method: 'credit', base: 113, tip: 20 }] })
  assert.equal(s.cardFee, 2.66)
  assert.equal(s.total, 115.66)
  assert.equal(s.tips, 20)
  assert.equal(s.payment.credit, 135.66)
  assert.equal(s.remaining, 0)
  balanced(s)
})

test('fixed credit fee + split with gift card', () => {
  const settings = { ...S, credit_surcharge_value: 1, credit_surcharge_mode: 'fixed' }
  const s = computeSale({ subtotal: 50, taxRate: 0.13, settings, pays: [{ method: 'gift_card', base: 30 }, { method: 'credit', base: 26.5, tip: 5 }] })
  assert.equal(s.cardFee, 1)
  assert.equal(s.remaining, 0)
  balanced(s)
})

test('tip is ignored on gift card payments', () => {
  const s = computeSale({ subtotal: 10, settings: S, pays: [{ method: 'gift_card', base: 10, tip: 3 }] })
  assert.equal(s.tips, 0)
  balanced(s)
})

test('e-transfer can carry a tip: kept with the non-cash tips, inside payment.etransfer, no card fee', () => {
  const s = computeSale({ subtotal: 10, settings: { credit_surcharge_value: 3, credit_surcharge_mode: 'percent' }, pays: [{ method: 'etransfer', base: 10, tip: 3 }] })
  assert.equal(s.cardTips, 3)
  assert.equal(s.cashTips, 0)
  assert.equal(s.cardFee, 0)
  assert.equal(s.payment.etransfer, 13)
  balanced(s)
})

test('cash tip is kept apart from card tips and sits in payment.cash (slip balances)', () => {
  const s = computeSale({ subtotal: 10, settings: S, pays: [{ method: 'cash', base: 10, tip: 3 }] })
  assert.equal(s.cashTips, 3)
  assert.equal(s.cardTips, 0)
  assert.equal(s.tips, 3)
  assert.equal(s.payment.cash, 13)
  balanced(s)
  const both = computeSale({ subtotal: 20, settings: S, pays: [{ method: 'cash', base: 10, tip: 2 }, { method: 'debit', base: 10, tip: 4 }] })
  assert.equal(both.cashTips, 2)
  assert.equal(both.cardTips, 4)
  assert.equal(both.grandTotal, 26)
  balanced(both)
})

test('cashHandover: change comes only from what is left after the bill and the tip', () => {
  assert.deepEqual(cashHandover({ given: 60, tip: 5, cashDue: 50 }), { base: 50, tip: 5, change: 5, tipOk: true })
  assert.deepEqual(cashHandover({ given: 55, tip: 5, cashDue: 50 }), { base: 50, tip: 5, change: 0, tipOk: true })
  assert.deepEqual(cashHandover({ given: 60, tip: 0, cashDue: 50 }), { base: 50, tip: 0, change: 10, tipOk: true })
  // tip bigger than what is left over: refused, nothing recorded
  assert.deepEqual(cashHandover({ given: 52, tip: 5, cashDue: 50 }), { base: 50, tip: 0, change: 0, tipOk: false })
  // part payment in cash (split), no tip: pays what was handed over
  assert.deepEqual(cashHandover({ given: 20, tip: 0, cashDue: 50 }), { base: 20, tip: 0, change: 0, tipOk: true })
  assert.equal(cashHandover({ given: 20, tip: 1, cashDue: 50 }).tipOk, false)
})

test('buildSlip: a cash tip is saved as cash_tip, split across techs', () => {
  const cart = { lines: [{ id: 'l1', techId: 't1', serviceId: 's1', price: 30 }, { id: 'l2', techId: 't2', serviceId: 's1', price: 30 }] }
  const techs = [{ id: 't1', name: 'Lan', commission_pct: 0.5 }, { id: 't2', name: 'Mai', commission_pct: 0.5 }]
  const services = [{ id: 's1', name: 'Gel', category: 'Mani', price: 30 }]
  const sale = computeSale({ subtotal: 60, settings: S, pays: [{ method: 'cash', base: 60, tip: 7 }] })
  const slip = buildSlip({ cart, techs, services, sale, cashTipByTech: splitTip(sale.cashTips, cart.lines), taxRate: 0, userId: 'u', date: '2026-12-01' })
  assert.equal(slip.total, 60)
  assert.equal(slip.payment_cash, 67)
  assert.deepEqual(slip.tips.map(t => [t.techId, t.cash_tip, t.card_tip]), [['t1', 3.5, 0], ['t2', 3.5, 0]])
})

test('splitTip: by service value, remainder to last, equal if prices 0', () => {
  assert.deepEqual(splitTip(10, [{ techId: 'a', price: 30 }, { techId: 'b', price: 60 }, { techId: 'a', price: 10 }]), { a: 4, b: 6 })
  assert.deepEqual(splitTip(10, [{ techId: 'a', price: 0 }, { techId: 'b', price: 0 }, { techId: 'c', price: 0 }]), { a: 3.33, b: 3.33, c: 3.34 })
  assert.deepEqual(splitTip(0, [{ techId: 'a', price: 1 }]), {})
})

test('cash quick amounts', () => {
  assert.deepEqual(cashQuickAmounts(47.46), [47.46, 50, 60, 100])
  assert.deepEqual(cashQuickAmounts(20), [20, 50, 100])
  assert.deepEqual(cashQuickAmounts(0), [])
})

test('buildSlip: commission on catalog price, tips per tech, payments copied', () => {
  const cart = { lines: [
    { id: 'l1', techId: 't1', serviceId: 's1', price: 45 },
    { id: 'l2', techId: 't2', serviceId: 's2', price: 25 },
  ] }
  const techs = [{ id: 't1', name: 'Lan', commission_pct: 0.5 }, { id: 't2', name: 'Mai', commission_pct: 0.4 }]
  const services = [{ id: 's1', name: 'Gel', category: 'Mani', price: 45 }, { id: 's2', name: 'Art', category: 'Add Ons', price: 0 }]
  const sale = computeSale({ subtotal: 70, taxRate: 0.13, settings: S, pays: [{ method: 'debit', base: 79.1, tip: 10 }] })
  const slip = buildSlip({ cart, techs, services, sale, tipByTech: splitTip(10, cart.lines), taxRate: 0.13, userId: 'u', date: '2026-12-01' })
  assert.equal(slip.subtotal, 70)
  assert.equal(slip.total, 79.1)
  assert.equal(slip.payment_debit, 89.1)
  assert.equal(slip.line_items[0].commission_amount, 22.5)
  assert.equal(slip.line_items[1].commission_base, 25)
  assert.equal(slip.line_items[1].commission_amount, 10)
  assert.deepEqual(slip.tips.map(t => [t.techId, t.card_tip]), [['t1', 6.43], ['t2', 3.57]])
  assert.equal(slip.clientName, 'Walk-in')
  assert.equal(slip.gift_card_number, null)
})

test('buildSlip: discount and client from the cart; tax after discount; commission unchanged', () => {
  const cart = { lines: [{ id: 'l1', techId: 't1', serviceId: 's1', price: 40 }], discount: { mode: 'fixed', value: 10, reason: null }, client: { id: 'c1', name: 'Hoa' } }
  const sale = computeSale({ subtotal: 40, discount: 10, taxRate: 0.13, settings: S, pays: [{ method: 'cash', base: 33.9 }] })
  assert.equal(sale.tax, 3.9)
  assert.equal(sale.remaining, 0)
  const slip = buildSlip({ cart, techs: [{ id: 't1', commission_pct: 0.5 }], services: [{ id: 's1', price: 50 }], sale, taxRate: 0.13, userId: 'u', date: 'd', discountReason: 'Discount' })
  assert.equal(slip.discount_amount, 10)
  assert.equal(slip.discount_reason, 'Discount')
  assert.equal(slip.clientId, 'c1')
  assert.equal(slip.clientName, 'Hoa')
  assert.equal(slip.line_items[0].commission_base, 50)
  assert.equal(slip.line_items[0].commission_amount, 25)
})

test('buildSlip: a typed name without a client is saved as the slip name', () => {
  const cart = { lines: [{ id: 'l1', techId: 't1', serviceId: 's1', price: 40 }], discount: null, client: null, customerName: 'Hoa' }
  const sale = computeSale({ subtotal: 40, settings: S, pays: [{ method: 'cash', base: 40 }] })
  const slip = buildSlip({ cart, techs: [{ id: 't1', commission_pct: 0.5 }], services: [{ id: 's1', price: 40 }], sale, taxRate: 0, userId: 'u', date: 'd' })
  assert.equal(slip.clientName, 'Hoa')
  assert.equal(slip.clientId, null)
})

test('buildSlip: records who collected the payment only when given', () => {
  const cart = { lines: [{ id: 'l1', techId: 't1', serviceId: 's1', price: 40 }] }
  const techs = [{ id: 't1', name: 'Lan', commission_pct: 0.5 }]
  const services = [{ id: 's1', name: 'Gel', category: 'Mani', price: 40 }]
  const sale = computeSale({ subtotal: 40, taxRate: 0, settings: S, pays: [{ method: 'cash', base: 40 }] })
  const base = { cart, techs, services, sale, taxRate: 0, userId: 'u', date: '2026-12-01' }
  const withC = buildSlip({ ...base, collectedBy: { id: 't1', name: 'Lan' } })
  assert.equal(withC.collected_by_tech_id, 't1')
  assert.equal(withC.collected_by_name, 'Lan')
  assert.equal('collected_by_tech_id' in buildSlip(base), false)
})

test('buildSlip: loyalty credits like the slip form (subtotal before discount, known client only)', () => {
  const lines = [{ id: 'l1', techId: 't1', serviceId: 's1', price: 45 }, { id: 'l2', techId: 't1', serviceId: 's2', price: 20 }]
  const techs = [{ id: 't1', name: 'Lan', commission_pct: 0.5 }]
  const services = [{ id: 's1', name: 'Gel', price: 45 }, { id: 's2', name: 'Art', price: 20 }]
  const sale = computeSale({ subtotal: 65, discount: 10, taxRate: 0, settings: S, pays: [{ method: 'cash', base: 55 }] })
  const base = { techs, services, sale, taxRate: 0, userId: 'u', date: 'd', loyaltySpend: 25 }
  assert.equal(buildSlip({ ...base, cart: { lines, client: { id: 'c1', name: 'Hoa' } } }).loyalty_credits_earned, 2)
  assert.equal(buildSlip({ ...base, cart: { lines } }).loyalty_credits_earned, 0)
  assert.equal(buildSlip({ ...base, loyaltySpend: 0, cart: { lines, client: { id: 'c1' } } }).loyalty_credits_earned, 0)
})

test('loyalty credits: typed amount, capped by balance and by the bill, worth $ per credit', async () => {
  const { maxCreditsFor, creditsWorth, computeSale, buildSlip } = await import('./checkoutPay.mjs')
  // 1 credit = $0.05: a $20 bill could take 400 credits, but the client only has 120
  assert.equal(maxCreditsFor({ balance: 120, value: 0.05, subtotal: 20 }), 120)
  assert.equal(maxCreditsFor({ balance: 1000, value: 0.05, subtotal: 20 }), 400)
  assert.equal(maxCreditsFor({ balance: 1000, value: 0.05, subtotal: 20, discount: 5 }), 300)
  assert.equal(maxCreditsFor({ balance: 10, value: 0, subtotal: 20 }), 0)
  assert.equal(creditsWorth(120, 0.05), 6)
  // the credits act as a discount before tax
  const s = computeSale({ subtotal: 50, discount: creditsWorth(100, 0.05), taxRate: 0.13, pays: [] })
  assert.equal(s.taxable, 45)
  assert.equal(s.serviceTotal, 50.85)
  // and are recorded on the slip apart from the staff discount
  const slip = buildSlip({
    cart: { lines: [{ id: 'l', serviceId: 's', techId: 't', price: 50 }], client: { id: 'c', name: 'A' } },
    techs: [{ id: 't', commission_pct: 0.5 }], services: [{ id: 's', price: 50 }], sale: s, taxRate: 0.13, userId: 'u', date: '2026-12-12',
    creditsUsed: 100, creditsValue: 0.05,
  })
  assert.equal(slip.referral_credits_used, 100)
  assert.equal(slip.referral_discount_amount, 5)
  assert.equal(slip.discount_amount, 0)
})
