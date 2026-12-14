import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanText, cleanRow, hourPx, textSizes, linesFor, TEXT_SIZES, ROW_SIZES } from './calendarView.mjs'

test('unknown values fall back to the old look', () => {
  assert.equal(cleanText('huge'), 'sm')
  assert.equal(cleanRow(null), 'normal')
  assert.equal(hourPx('normal'), 72)
  assert.equal(textSizes('x').event, 11)
})
test('sizes only grow', () => {
  const ev = TEXT_SIZES.map(s => textSizes(s).event)
  assert.deepEqual([...ev].sort((a, b) => a - b), ev)
  const rows = ROW_SIZES.map(hourPx)
  assert.deepEqual([...rows].sort((a, b) => a - b), rows)
})
test('line count matches the old rule at the small size', () => {
  assert.equal(linesFor(44, 13), 3)
  assert.equal(linesFor(43, 13), 2)
  assert.equal(linesFor(28, 13), 2)
  assert.equal(linesFor(27, 13), 1)
})
