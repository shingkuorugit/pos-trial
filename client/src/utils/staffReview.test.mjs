import test from 'node:test'
import assert from 'node:assert/strict'
import { staffReview } from './staffReview.mjs'

const names = { u1: 'Amy', u2: 'Bob' }
const services = [{ id: 's1', price: 50 }, { id: 'tbd', price: 0 }]

test('discounts, percent and the biggest one, voided slips ignored', () => {
  const rows = staffReview({
    names, services, closes: [],
    slips: [
      { created_by: 'u1', subtotal: 100, discount_amount: 10, discount_reason: 'friend', date: '2026-12-01', line_items: [] },
      { created_by: 'u1', subtotal: 100, discount_amount: 30, discount_reason: 'regular', date: '2026-12-02', line_items: [] },
      { created_by: 'u1', subtotal: 100, discount_amount: 99, is_voided: true, line_items: [] },
      { created_by: 'u2', subtotal: 200, discount_amount: 0, line_items: [] },
    ],
  })
  const amy = rows.find(r => r.name === 'Amy')
  assert.equal(amy.slips, 2)
  assert.equal(amy.discountTotal, 40)
  assert.equal(amy.discountCount, 2)
  assert.equal(amy.discountPct, 0.2)
  assert.deepEqual(amy.biggest, { amount: 30, reason: 'regular', date: '2026-12-02' })
  assert.equal(rows.find(r => r.name === 'Bob').discountCount, 0)
})

test('lines sold below the menu price count, custom-price services do not', () => {
  const [r] = staffReview({
    names, services, closes: [],
    slips: [{ created_by: 'u1', subtotal: 85, discount_amount: 0, line_items: [
      { service_id: 's1', price: 35 }, { service_id: 's1', price: 50 }, { service_id: 'tbd', price: 20 },
    ] }],
  })
  assert.equal(r.belowMenuLines, 1)
  assert.equal(r.belowMenuAmount, 15)
})

test('daily close variance is attributed to who closed', () => {
  const rows = staffReview({
    names, services, slips: [],
    closes: [
      { closed_by: 'u2', variance_cash: -5, variance_credit: 2 },
      { closed_by: 'u2', variance_cash: 3 },
    ],
  })
  assert.equal(rows[0].name, 'Bob')
  assert.equal(rows[0].closes, 2)
  assert.equal(rows[0].closeVarianceNet, 0)
  assert.equal(rows[0].closeVarianceAbs, 10)
})

test('an unknown or missing login still gets a row', () => {
  const [r] = staffReview({ names, services, closes: [], slips: [{ created_by: null, subtotal: 10, discount_amount: 0, line_items: [] }] })
  assert.equal(r.name, 'Unknown login')
})
