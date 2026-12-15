import test from 'node:test'
import assert from 'node:assert/strict'
import { filterSlips, sortSlips, kindsOf, tipsOf } from './slipFilter.mjs'
const slips = [
  { id: 1, clientName: 'Ann Lee', total: 50, payment_cash: 50, created_at: '2026-01-01T10:00', line_items: [{ techName: 'Amy', serviceName: 'Gel' }], tips: [] },
  { id: 2, clientName: 'Bo', total: 22.6, payment_credit: 22.6, discount_amount: 5, created_at: '2026-01-01T11:00', line_items: [{ techName: 'Van', serviceName: 'Acrylic' }], tips: [{ cash_tip: 0, card_tip: 4 }] },
]
test('filter by kind, text, amount, tips', () => {
  assert.deepEqual(filterSlips(slips, { kind: 'credit' }).map(s => s.id), [2])
  assert.deepEqual(filterSlips(slips, { q: 'amy' }).map(s => s.id), [1])
  assert.deepEqual(filterSlips(slips, { q: '$22.60' }).map(s => s.id), [2])
  assert.deepEqual(filterSlips(slips, { q: 'cash' }).map(s => s.id), [1])
  assert.deepEqual(filterSlips(slips, { onlyTips: true }).map(s => s.id), [2])
  assert.deepEqual(filterSlips(slips, { onlyDiscount: true }).map(s => s.id), [2])
})
test('sort and helpers', () => {
  assert.deepEqual(sortSlips(slips, 'high').map(s => s.id), [1, 2])
  assert.deepEqual(sortSlips(slips).map(s => s.id), [2, 1])
  assert.equal(kindsOf(slips[0])[0].key, 'cash'); assert.equal(tipsOf(slips[1]), 4)
})
