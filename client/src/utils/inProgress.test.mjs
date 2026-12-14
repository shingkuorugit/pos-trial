import test from 'node:test'
import assert from 'node:assert/strict'
import { isDueNow, inProgressList, runningTechs, isStartingSoon, isPreviousDay } from './inProgress.mjs'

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

test('runningTechs: a started tech with time left and nothing later; not for other statuses or later services', () => {
  const it = (tech, a, b) => ({ tech_id: tech, start_at: a, end_at: b, active: true })
  const ap = (status, items) => ({ status, items })
  // now 18:05Z: A runs 17:30–18:45 (40 min left); B ended 18:00; C has a later service at 18:45
  const items = [it('A', '2026-12-04T17:30:00Z', '2026-12-04T18:45:00Z'), it('B', '2026-12-04T17:00:00Z', '2026-12-04T18:00:00Z'),
    it('C', '2026-12-04T17:30:00Z', '2026-12-04T18:15:00Z'), it('C', '2026-12-04T18:15:00Z', '2026-12-04T18:45:00Z')]
  assert.deepEqual(runningTechs(ap('started', items), NOW), [{ techId: 'A', minutesLeft: 40 }, { techId: 'B', minutesLeft: 0 }]) // B is past its booked end
  assert.deepEqual(runningTechs(ap('booked', items), NOW), [])
  // already past the booked end: Finish still shows (records the time) until it was pressed
  const over = [it('A', '2026-12-04T17:30:00Z', '2026-12-04T18:05:30Z')]
  assert.deepEqual(runningTechs(ap('started', over), NOW), [{ techId: 'A', minutesLeft: 0 }])
  assert.deepEqual(runningTechs({ ...ap('started', over), service_end_marked: true }, NOW), [])
  assert.deepEqual(runningTechs({ status: 'booked', arrived_at: '2026-12-04T17:35:00Z', items: over }, NOW), [{ techId: 'A', minutesLeft: 0 }]) // Arrived is enough
  assert.deepEqual(runningTechs({ status: 'booked', service_started_at: '2026-12-04T17:35:00Z', items: over }, NOW), [{ techId: 'A', minutesLeft: 0 }])
})

test('isStartingSoon: booked/arrived within 20 minutes only; inProgressList marks them soon', () => {
  // NOW = 18:05Z
  assert.equal(isStartingSoon(appt('booked', '2026-12-04T18:20:00Z'), NOW), true)
  assert.equal(isStartingSoon(appt('arrived', '2026-12-04T18:25:00Z'), NOW), true)   // exactly 20 min
  assert.equal(isStartingSoon(appt('booked', '2026-12-04T18:26:00Z'), NOW), false)
  assert.equal(isStartingSoon(appt('booked', '2026-12-04T18:00:00Z'), NOW), false)   // already due, not "soon"
  assert.equal(isStartingSoon(appt('pending', '2026-12-04T18:20:00Z'), NOW), false)
  const list = inProgressList([], [appt('booked', '2026-12-04T18:20:00Z', { id: 'later' }), appt('booked', '2026-12-04T17:30:00Z', { id: 'due' })], NOW)
  assert.deepEqual(list.map(a => [a.id, !!a.dueOnly, !!a.soon]), [['due', true, false], ['later', false, true]])
})

test('visits from earlier days that are still open go to the previous-days list, not today', () => {
  const old = appt('booked', '2026-12-02T18:00:00Z', { id: 'old' })
  const oldStarted = appt('started', '2026-12-03T15:00:00Z', { id: 'oldS' })
  const today = appt('booked', '2026-12-04T18:00:00Z', { id: 'today' })
  assert.equal(isPreviousDay(old, NOW), true)
  assert.equal(isPreviousDay(today, NOW), false)
  assert.equal(isPreviousDay(appt('completed', '2026-12-02T18:00:00Z'), NOW), false)
  const list = inProgressList([oldStarted], [old, today], NOW)
  assert.deepEqual(list.filter(a => a.previous).map(a => a.id), ['old', 'oldS'])
  assert.deepEqual(list.filter(a => !a.previous).map(a => a.id), ['today'])
})

import { visitStage } from './inProgress.mjs'

test('visitStage groups visits by where they are', () => {
  const now = Date.parse('2026-12-14T18:00:00Z')
  const item = { active: true, tech_id: 't1', start_at: '2026-12-14T17:00:00Z', end_at: '2026-12-14T17:45:00Z' }
  assert.equal(visitStage({ status: 'booked', items: [item] }, now), 'expected')
  assert.equal(visitStage({ status: 'booked', arrived_at: '2026-12-14T17:00:00Z', items: [item] }, now), 'waiting')
  assert.equal(visitStage({ status: 'arrived', items: [item] }, now), 'waiting')
  assert.equal(visitStage({ status: 'started', items: [{ ...item, end_at: '2026-12-14T19:00:00Z' }] }, now), 'working')
  assert.equal(visitStage({ status: 'booked', service_started_at: '2026-12-14T17:00:00Z', items: [{ ...item, end_at: '2026-12-14T19:00:00Z' }] }, now), 'working')
  assert.equal(visitStage({ status: 'started', service_end_marked: true, items: [item] }, now), 'ready')
})

import { serviceProgress } from './inProgress.mjs'
test('serviceProgress: minutes since the service started against the booked length', () => {
  const appt = { status: 'started', service_started_at: '2026-12-14T19:00:00Z', items: [{ start_at: '2026-12-14T19:00:00Z', end_at: '2026-12-14T19:30:00Z' }, { start_at: '2026-12-14T19:30:00Z', end_at: '2026-12-14T20:00:00Z' }] }
  const p = serviceProgress(appt, Date.parse('2026-12-14T19:15:00Z'))
  assert.equal(p.elapsedMin, 15); assert.equal(p.totalMin, 60); assert.equal(Math.round(p.pct), 25); assert.equal(p.over, false)
  const late = serviceProgress(appt, Date.parse('2026-12-14T20:10:00Z'))
  assert.equal(late.pct, 100); assert.equal(late.over, true)
  assert.equal(serviceProgress({ status: 'booked', items: appt.items }, Date.now()), null)
})
