import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDay } from './availability.mjs'
import { planSplit, unitsOf, worthOffering } from './splitServices.mjs'

const DATE = '2026-12-08'
const m = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b }
const day = (busy = {}) => buildDay({
  techs: ['A', 'B'].map(id => ({ id, name: id, commission_pct: 0.5 })), date: DATE, mode: 'fair_share', cleanup: 0,
  qualified: new Set(['A:man', 'A:ped', 'B:man', 'B:ped']),
  shiftData: { overrides: ['A', 'B'].map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '19:00' }] })) },
  busy: new Map([['A', busy.A ?? []], ['B', busy.B ?? []]]), commission: new Map(),
})
const items = (flexible = true) => [
  { id: 'i1', serviceId: 'man', techId: 'A', start: m('17:00'), end: m('18:00'), flexible },
  { id: 'i2', serviceId: 'ped', techId: 'A', start: m('18:00'), end: m('19:00'), flexible },
]
const q = (t, s) => ['A', 'B'].includes(t)
const run = (d, it, extra = {}) => planSplit(d, { units: unitsOf(it), techId: 'A', from: m('17:00'), qualified: q, ...extra })

test('the free tech takes the later service in parallel and the visit ends an hour sooner', () => {
  const d = buildDay({ ...day(), techs: day().techs, qualified: day().qualified, shiftData: { overrides: ['A', 'B'].map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '20:00' }] })) }, busy: new Map([['A', []], ['B', []]]), date: DATE, mode: 'fair_share' })
  const p = run(d, items())
  assert.equal(p.saved, 60)
  assert.equal(p.moved.length, 1)
  assert.equal(p.moved[0].techId, 'B')
  assert.equal(p.moved[0].start, m('17:00'))
  assert.ok(worthOffering(p))
})

test('the other tech is busy until the second slot: still saves nothing, no offer', () => {
  const d = day({ B: [{ start: m('16:00'), end: m('18:00'), kind: 'appt' }] })
  assert.equal(run(d, items()), null)
})

test('the other tech free from 17:30 only: saves 30', () => {
  const d = day({ B: [{ start: m('16:00'), end: m('17:30'), kind: 'appt' }] })
  const p = run(d, items())
  assert.equal(p.saved, 30)
  assert.equal(p.moved[0].start, m('17:30'))
})

test('fixed (specific tech) units are not moved unless allowed, and are flagged preferred when they are', () => {
  const d = buildDay({ ...day(), shiftData: { overrides: ['A', 'B'].map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '20:00' }] })), }, busy: new Map([['A', []], ['B', []]]), date: DATE, mode: 'fair_share', qualified: day().qualified, techs: day().techs })
  assert.equal(run(d, items(false)), null)
  const p = run(d, items(false), { allowFixed: true })
  assert.equal(p.moved[0].preferred, true)
})

test('add-ons stay with their main service', () => {
  const it = [...items(), { id: 'i3', serviceId: 'art', techId: 'A', start: m('19:00'), end: m('19:30'), flexible: true }]
  const u = unitsOf(it, s => s === 'art')
  assert.equal(u.length, 2)
  assert.deepEqual(u[1].itemIds, ['i2', 'i3'])
})

test('pick-one services are never done at the same time', () => {
  const it = items().map(x => ({ ...x, exclusiveGroup: 'hands' }))
  const d = day()
  assert.equal(run(d, it), null)
})

test('the original tech always keeps the biggest service, even when it comes second', () => {
  const d = buildDay({ ...day(), shiftData: { overrides: ['A', 'B'].map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '20:00' }] })) }, busy: new Map([['A', []], ['B', []]]), date: DATE, mode: 'fair_share', qualified: day().qualified, techs: day().techs })
  const it = [
    { id: 'i1', serviceId: 'man', techId: 'A', start: m('17:00'), end: m('17:30'), flexible: true, price: 20 },
    { id: 'i2', serviceId: 'ped', techId: 'A', start: m('17:30'), end: m('18:30'), flexible: true, price: 65 },
  ]
  const p = run(d, it)
  assert.equal(p.moved.length, 1)
  assert.equal(p.moved[0].key, 'i1')       // the small service goes to the other tech
  assert.equal(p.placements.find(x => x.key === 'i2').techId, 'A')
})
