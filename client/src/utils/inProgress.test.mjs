import test from 'node:test'
import assert from 'node:assert/strict'
import { isDueNow, inProgressList } from './inProgress.mjs'

// 2026-12-04 18:05 UTC = 13:05 in Toronto (EST, UTC-5)
const NOW = Date.parse('2026-12-04T18:05:00Z')
const appt = (status, start, extra = {}) => ({ id: `${status}-${start}`, status, items: [{ start_at: start, active: true }], ...extra })

test('booked for 1:00pm and it is 1:05pm: due; booked for 1:30pm: not yet', () => {
  assert.equal(isDueNow(appt('booked', '2026-12-04T18:00:00Z'), NOW), true)
  assert.equal(isDueNow(appt('booked', '2026-12-04T18:30:00Z'), NOW), false)
})

test('arrived counts too; pending, completed, cancelled and no-show never do', () => {
  assert.equal(isDueNow(appt('arrived', '2026-12-04T17:00:00Z'), NOW), true)
  for (const s of ['pending', 'completed', 'cancelled', 'no_show', 'started']) assert.equal(isDueNow(appt(s, '2026-12-04T17:00:00Z'), NOW), false, s)
})

test('only today (salon time): yesterday evening is not due', () => {
  assert.equal(isDueNow(appt('booked', '2026-12-03T22:00:00Z'), NOW), false)
  // 00:30 UTC on the 4th is still the evening of the 3rd in Toronto
  assert.equal(isDueNow(appt('booked', '2026-12-04T00:30:00Z'), NOW), false)
})

test('inactive services and appointments with no start are ignored', () => {
  assert.equal(isDueNow({ status: 'booked', items: [{ start_at: '2026-12-04T17:00:00Z', active: false }] }, NOW), false)
  assert.equal(isDueNow({ status: 'booked', items: [] }, NOW), false)
})

test('inProgressList: started first-class, due ones marked dueOnly, no duplicates, oldest first', () => {
  const started = [appt('started', '2026-12-04T17:30:00Z', { id: 's1' })]
  const cand = [appt('booked', '2026-12-04T17:00:00Z', { id: 'b1' }), appt('booked', '2026-12-04T19:00:00Z', { id: 'later' }), { ...started[0] }]
  const list = inProgressList(started, cand, NOW)
  assert.deepEqual(list.map(a => [a.id, !!a.dueOnly]), [['b1', true], ['s1', false]])
})
