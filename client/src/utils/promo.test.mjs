import test from 'node:test'
import assert from 'node:assert/strict'
import { promoDiscount, promoLabel, codeUsable } from './promo.mjs'

const lines = [{ category: 'Manicure', price: 50 }, { category: 'Pedicure', price: 70 }]
test('percent applies only to the chosen categories', () => {
  assert.equal(promoDiscount({ discountType: 'percent', discountValue: 20, categories: ['Manicure'] }, lines), 10)
  assert.equal(promoDiscount({ discountType: 'percent', discountValue: 10, categories: [] }, lines), 12)
})
test('dollar promo is capped at the matching price; no match = 0', () => {
  assert.equal(promoDiscount({ discountType: 'amount', discountValue: 80, categories: ['Manicure'] }, lines), 50)
  assert.equal(promoDiscount({ discountType: 'amount', discountValue: 10, categories: ['Waxing'] }, lines), 0)
  assert.equal(promoDiscount(null, lines), 0)
})
test('labels', () => {
  assert.equal(promoLabel({ discountType: 'percent', discountValue: 20, categories: ['Manicure', 'Pedicure'] }), '20% off Manicure, Pedicure')
  assert.equal(promoLabel({ discountType: 'amount', discountValue: 10, categories: [] }), '$10 off any service')
})
test('code usable rules', () => {
  const future = new Date(Date.now() + 86400000).toISOString()
  assert.equal(codeUsable({ expires_at: future }), true)
  assert.equal(codeUsable({ expires_at: future, redeemed_at: 'x' }), false)
  assert.equal(codeUsable({ expires_at: '2020-01-01' }), false)
  assert.equal(codeUsable({ expires_at: future, appointment_id: 'A' }), false)
  assert.equal(codeUsable({ expires_at: future, appointment_id: 'A' }, Date.now(), 'A'), true)
})

import { discountOf, discountReasonOf, setPromo, emptyCart } from './checkoutCart.mjs'
test('cart: promo adds to the discount, capped at the subtotal, with its reason', () => {
  const cart = { ...emptyCart(), lines: [{ id: 'a', techId: 't', serviceId: 's', price: 50, parentId: null }] }
  const withPromo = setPromo(cart, { name: 'Holiday', amount: 10 })
  assert.equal(discountOf(withPromo), 10)
  assert.equal(discountReasonOf(withPromo), 'Online promo: Holiday')
  assert.equal(discountOf(setPromo(cart, { name: 'Big', amount: 999 })), 50)
  assert.equal(setPromo(withPromo, null).promo, null)
})
