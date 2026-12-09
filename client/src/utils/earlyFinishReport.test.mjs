import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeEarly } from './earlyFinishReport.mjs'

test('summarizeEarly: per tech counts, minutes, average, share of completed services', () => {
  const rows = [
    { tech_id: 'A', minutes_early: 20, source: 'button' }, { tech_id: 'A', minutes_early: 10, source: 'checkout' },
    { tech_id: 'B', minutes_early: 30, source: 'button' },
  ]
  const r = summarizeEarly(rows, [{ id: 'A', name: 'Amy' }, { id: 'B', name: 'Bo' }], new Map([['A', 10], ['B', 0]]))
  assert.equal(r.total, 3); assert.equal(r.minutes, 60); assert.equal(r.avg, 20)
  assert.deepEqual(r.byTech.map(t => [t.name, t.count, t.button, t.checkout, t.minutes, t.avg, t.max, t.share]),
    [['Amy', 2, 1, 1, 30, 15, 20, 0.2], ['Bo', 1, 1, 0, 30, 30, 30, null]])
  assert.deepEqual(summarizeEarly([], []).byTech, [])
})
