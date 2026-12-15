import test from 'node:test'
import assert from 'node:assert/strict'
import { applyClientView } from './clientView.mjs'

const cs = [
  { id: 'a', name: 'Ann', visit_count: 2, last_visit_date: '2026-01-01' },
  { id: 'b', name: 'Bea', visit_count: 12, last_visit_date: '2026-12-01' },
  { id: 'c', name: 'Cy', visit_count: 0 },
]
const spend = new Map([['a', 90], ['b', 640]])
const ids = r => r.map(c => c.id).join('')

test('sort by spend, highest first, no-spend last', () => assert.equal(ids(applyClientView(cs, { sortBy: 'spend', spend })), 'bac'))
test('minimum visits and minimum spend filters', () => {
  assert.equal(ids(applyClientView(cs, { minVisits: 5 })), 'b')
  assert.equal(ids(applyClientView(cs, { minSpend: 100, spend })), 'b')
  assert.equal(ids(applyClientView(cs, { minSpend: 50, minVisits: 2, spend })), 'ab')
})
test('existing filters and sorts still work', () => {
  assert.equal(ids(applyClientView(cs, { filterBy: 'neverVisited' })), 'c')
  assert.equal(ids(applyClientView(cs, { filterBy: 'inactive', cutoffStr: '2026-06-01' })), 'ac')
  assert.equal(ids(applyClientView(cs, { sortBy: 'lastVisit' })), 'bac')
  assert.equal(ids(applyClientView(cs, { sortBy: 'visits' })), 'bac')
  assert.equal(ids(applyClientView(cs, { search: 'be' })), 'b')
})
