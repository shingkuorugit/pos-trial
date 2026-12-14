import test from 'node:test'
import assert from 'node:assert/strict'
import { commissionBases, commissionOf, commissionBasis } from './commission.mjs'

test('before: discount never lowers the base (catalog price wins)', () => {
  const b = commissionBases([{ price: 100, catalogPrice: 100 }], 10, 'before')
  assert.deepEqual(b, [100]); assert.equal(commissionOf(b[0], 0.5), 50)
})
test('after: $100 with 10% off at 50% pays $45', () => {
  const b = commissionBases([{ price: 100, catalogPrice: 100 }], 10, 'after')
  assert.deepEqual(b, [90]); assert.equal(commissionOf(b[0], 0.5), 45)
})
test('after: discount is shared by price across lines and sums back', () => {
  const b = commissionBases([{ price: 60 }, { price: 40 }], 10, 'after')
  assert.deepEqual(b, [54, 36])
})
test('after: never below zero, no discount = full price, price override used', () => {
  assert.deepEqual(commissionBases([{ price: 20 }], 50, 'after'), [0])
  assert.deepEqual(commissionBases([{ price: 80, catalogPrice: 100 }], 0, 'after'), [80])
  assert.deepEqual(commissionBases([{ price: 80, catalogPrice: 100 }], 0, 'before'), [100])
})
test('setting defaults to before', () => {
  assert.equal(commissionBasis({}), 'before'); assert.equal(commissionBasis({ commission_basis: 'after' }), 'after')
})
