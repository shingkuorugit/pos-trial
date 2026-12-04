import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanView, gridClass, cartColsClass, VIEWS } from './viewSize.mjs'

test('unknown view falls back to medium', () => {
  assert.equal(cleanView('huge'), 'medium')
  assert.equal(cleanView(null), 'medium')
  for (const v of VIEWS) assert.equal(cleanView(v), v)
})
test('cart gets wider as the tiles get bigger', () => {
  assert.equal(new Set(VIEWS.map(cartColsClass)).size, VIEWS.length)
})
test('every view has its own grid', () => {
  assert.equal(new Set(VIEWS.map(gridClass)).size, VIEWS.length)
  assert.match(gridClass('list'), /grid-cols-1/)
})
