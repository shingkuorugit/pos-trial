import test from 'node:test'
import assert from 'node:assert/strict'
import { dateOptions, dayLabel, guestsFromCart, qualifiedRows, slotStarts, assignAny } from './bookLater.mjs'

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
test('staff overrun: a service may finish past the shift end, but never start after it', () => {
  const d = { ...day(), overrun: 60 } // shift ends 11:00, 30-min service
  const starts = slotStarts({ day: d, guests, interval: 30 })
  assert.deepEqual(starts, [540, 570, 600, 630]) // 10:30 still fits inside; nothing starts at or after 11:00
  const long = [{ lines: [{ serviceId: 's1', techId: 't1', duration: 60, price: 0 }] }]
  assert.deepEqual(slotStarts({ day: day(), guests: long, interval: 30 }), [540, 570, 600]) // strict (online): must end by 11:00
  assert.deepEqual(slotStarts({ day: d, guests: long, interval: 30 }), [540, 570, 600, 630]) // 10:30–11:30 allowed for staff
})
test('earliest cuts the morning off (today)', () => {
  assert.deepEqual(slotStarts({ day: day(), guests, interval: 30, earliest: 585 }), [600, 630])
})

test('assignAny: the engine picks the techs for the cart; add-ons stay with their service; flexible day', async () => {
  const { buildDay } = await import('./availability.mjs')
  const DATE = '2026-12-08'
  const day = buildDay({
    techs: ['A', 'B'].map(id => ({ id, name: id, commission_pct: 0.5 })), date: DATE, mode: 'fair_share', cleanup: 0, flex: true,
    qualified: new Set(['A:s1', 'B:s1', 'A:s2', 'B:s2']),
    shiftData: { overrides: ['A', 'B'].map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '19:00' }] })) },
    busy: new Map([['A', [{ start: 14 * 60, end: 15 * 60, kind: 'appt' }]], ['B', []]]),
  })
  const services = [{ id: 's1', name: 'Gel', duration_min: 60 }, { id: 's2', name: 'Art', duration_min: 30 }]
  const cart = { lines: [
    { id: 'l1', techId: 'A', serviceId: 's1', price: 50, parentId: null },
    { id: 'l2', techId: 'A', serviceId: 's2', price: 10, parentId: 'l1' },
  ] }
  const plan = assignAny({ day, cart, services, start: 14 * 60 })
  assert.equal(plan.length, 2)
  assert.equal(plan[0].techId, 'B')          // A is busy then
  assert.equal(plan[1].techId, 'B')          // the add-on stays with its service
  assert.equal(plan[1].startMin, 15 * 60)
})
