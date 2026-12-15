import test from 'node:test'
import assert from 'node:assert/strict'
import { searchServices } from './serviceSearch.mjs'

const menu = [
  { id: 1, name: 'Biogel Manicure', category: 'Manicure', price: 55 },
  { id: 2, name: 'Bionail Fill', category: 'Nails', price: 40 },
  { id: 3, name: 'Tribio Set', category: 'Nails', price: 70 },
  { id: 4, name: 'Gel Manicure', category: 'Manicure', price: 40.0 },
  { id: 5, name: 'Pedicure 40 min', category: 'Pedicure', price: 65 },
  { id: 6, name: 'Brow Wax', category: 'Waxing', price: 140 },
  { id: 7, name: 'Custom art', category: 'Art', price: 0 },
]
const ids = r => r.map(s => s.id)

test('text matches anywhere in the name, case-insensitive', () => assert.deepEqual(ids(searchServices(menu, 'BIO')), [1, 2, 3]))
test('a number finds the exact price and names containing it, not $140', () => assert.deepEqual(ids(searchServices(menu, '40')), [2, 4, 5]))
test('all words are needed; category counts', () => {
  assert.deepEqual(ids(searchServices(menu, 'gel mani')), [1, 4])
  assert.deepEqual(ids(searchServices(menu, 'wax')), [6])
  assert.deepEqual(ids(searchServices(menu, 'nails 40')), [2])
})
test('empty search and no match', () => {
  assert.deepEqual(searchServices(menu, '  '), [])
  assert.deepEqual(searchServices(menu, 'zzz'), [])
})
test('accents ignored and $ price works', () => {
  assert.deepEqual(ids(searchServices([{ id: 9, name: 'Sơn gel', category: 'Nails', price: 30 }], 'son gel')), [9])
  assert.deepEqual(ids(searchServices(menu, '$55')), [1])
})
