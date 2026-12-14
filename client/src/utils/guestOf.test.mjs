import test from 'node:test'
import assert from 'node:assert/strict'
import { guestOfName } from './guestOf.mjs'

test('a different person on a booking made by a client is a guest of that client', () => assert.equal(guestOfName('Mai Tran', 'Kota Dang'), 'Kota Dang'))
test('the same person (case, accents, middle names) is not a guest', () => {
  assert.equal(guestOfName('kota dang', 'Kota Dang'), '')
  assert.equal(guestOfName('Kota Minh Dang', 'Kota Dang'), '')
  assert.equal(guestOfName('Zoë Ng', 'Zoe Ng'), '')
})
test('walk-ins and missing names are never "guest of"', () => {
  assert.equal(guestOfName('Walk-in', 'Kota Dang'), '')
  assert.equal(guestOfName('', 'Kota Dang'), '')
  assert.equal(guestOfName('Mai Tran', ''), '')
})
