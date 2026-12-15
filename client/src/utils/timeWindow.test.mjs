import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_WINDOW, windowMinutes, windowError } from './timeWindow.mjs'

test('any time covers the whole day', () => assert.deepEqual(windowMinutes(DEFAULT_WINDOW), { startMin: 0, endMin: 1440 }))
test('between 1pm and 5pm', () => assert.deepEqual(windowMinutes({ any: false, start: 780, end: 1020 }), { startMin: 780, endMin: 1020 }))
test('the end must be after the start', () => {
  assert.equal(windowError({ any: false, start: 1020, end: 780 }), true)
  assert.equal(windowError({ any: false, start: 780, end: 780 }), true)
  assert.equal(windowError({ any: false, start: 780, end: 1020 }), false)
  assert.equal(windowError({ any: true, start: 1020, end: 780 }), false)
})
