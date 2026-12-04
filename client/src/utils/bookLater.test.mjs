import test from 'node:test'
import assert from 'node:assert/strict'
import { dateOptions, dayLabel, guestsFromCart, qualifiedRows, slotStarts } from './bookLater.mjs'

const services = [{ id: 's1', duration_min: 30 }, { id: 's2', duration_min: 15 }, { id: 's3' }]
const cart = { lines: [
  { id: 'a', techId: 't1', serviceId: 's1', price: 40 },
  { id: 'b', techId: 't1', serviceId: 's2', price: 5, parentId: 'a' },
  { id: 'c', techId: 't2', serviceId: 's3', price: 20 },
] }

test('guests: one per tech, lines in order, add-on flagged, default 30 min', () => {
  const g = guestsFromCart({ cart, services })
  assert.equal(g.length, 2)
  assert.deepEqual(g[0].lines.map(l => [l.serviceId, l.duration, l.isAddon]), [['s1', 30, false], ['s2', 15, true]])
  assert.equal(g[1].lines[0].duration, 30)
})

test('techs with no ticked services can do everything', () => {
  const rows = qualifiedRows([{ id: 't1' }, { id: 't2' }], [{ tech_id: 't1', service_id: 's1' }], services)
  assert.ok(rows.some(r => r.tech_id === 't2' && r.service_id === 's3'))
  assert.equal(rows.filter(r => r.tech_id === 't1').length, 1)
})

test('dates and labels', () => {
  assert.deepEqual(dateOptions('2026-12-03', 3), ['2026-12-03', '2026-12-04', '2026-12-05'])
  assert.equal(dayLabel('2026-12-03', { today: '2026-12-03' }), 'Today')
  assert.equal(dayLabel('2026-12-04', { today: '2026-12-03' }), 'Tomorrow')
  assert.match(dayLabel('2026-12-05', { today: '2026-12-03' }), /Sat/)
})

// A hand-made day: tech t1 works 9:00–11:00 (540–660); busy 9:30–10:00 with 5 min cleanup.
const day = (taken = []) => ({
  techs: [{ id: 't1', commission_pct: 0 }],
  qualified: new Set(['t1:s1']),
  byTech: new Map([['t1', { shifts: [{ start: 540, end: 660 }], taken, load: 0, commission: 0, pct: 0 }]]),
  cleanup: 5,
})
const guests = [{ lines: [{ serviceId: 's1', techId: 't1', duration: 30, price: 0 }] }]

test('free day: every step that fits', () => {
  assert.deepEqual(slotStarts({ day: day(), guests, interval: 30 }), [540, 570, 600, 630])
})
test('a booking removes the times that clash (with cleanup) and offers the first gap', () => {
  const starts = slotStarts({ day: day([{ start: 570, end: 600, kind: 'appt' }]), guests, interval: 30 })
  assert.ok(!starts.includes(540) && !starts.includes(570))
  assert.ok(starts.includes(605))
})
test('earliest cuts the morning off (today)', () => {
  assert.deepEqual(slotStarts({ day: day(), guests, interval: 30, earliest: 585 }), [600, 630])
})
