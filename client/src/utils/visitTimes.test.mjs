import test from 'node:test'
import assert from 'node:assert/strict'
import { visitRows, summarizeVisits } from './visitTimes.mjs'

const T = h => `2026-12-04T${h}:00Z`
const utcToSalon = d => ({ minutes: ((d.getUTCHours() - 5 + 24) % 24) * 60 + d.getUTCMinutes() })
const appt = (id, o) => ({ id, customer_name: id, service_start_marked: true, items: [{ tech_id: 'A', start_at: T('18:00'), end_at: T('19:00'), active: true }], ...o })

test('visitRows: wait, delay, length vs booked; unmarked starts are ignored', () => {
  const rows = visitRows([
    appt('v1', { arrived_at: T('17:50'), service_started_at: T('18:10'), service_ended_at: T('19:20') }),   // waited 20, 10 late, 70 min vs 60 booked
    appt('v2', { service_started_at: T('18:00'), service_ended_at: T('18:50') }),                              // no arrival, on time, 50 min
    appt('v3', { service_start_marked: false, service_started_at: T('18:00') }),
    appt('v4', { items: [], service_started_at: T('18:00') }),
  ], utcToSalon)
  assert.deepEqual(rows.map(r => [r.id, r.wait, r.delay, r.length, r.booked, r.over, r.hour]), [['v1', 20, 10, 70, 60, 10, 13], ['v2', null, 0, 50, 60, -10, 13]])
})

test('summarizeVisits: overall, per tech and per hour', () => {
  const rows = visitRows([
    appt('v1', { arrived_at: T('17:50'), service_started_at: T('18:10'), service_ended_at: T('19:20') }),
    appt('v2', { service_started_at: T('18:00'), service_ended_at: T('18:50') }),
  ], utcToSalon)
  const s = summarizeVisits(rows, [{ id: 'A', name: 'Amy' }])
  assert.equal(s.all.visits, 2); assert.equal(s.all.avgWait, 20); assert.equal(s.all.waitCount, 1)
  assert.equal(s.all.avgDelay, 5); assert.equal(s.all.lateCount, 1)
  assert.equal(s.all.avgOver, 0); assert.equal(s.all.overCount, 1)
  assert.equal(s.byTech[0].name, 'Amy'); assert.equal(s.byHour[0].hour, 13)
})
