import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDay, assignAt, findStartTimes } from './availability.mjs'
import { planMoves, relocate, tightness } from './flexMove.mjs'

// "Any professional" bookings are flexible: they can be moved to another free tech so a later client
// who wants that specific tech still gets the slot.

const DATE = '2026-12-08'
const m = hhmm => { const [h, mm] = hhmm.split(':').map(Number); return h * 60 + mm }
let n = 0
const flexEntry = (tech, s, e, extra = {}) => ({ start: m(s), end: m(e), kind: 'appt', flex: { group: `ap${n++}:0:${tech}`, itemId: `i${n}`, serviceId: 'svc', addon: false, apptId: `ap${n}`, ...extra } })
const fixed = (s, e) => ({ start: m(s), end: m(e), kind: 'appt' })

function day({ techs = ['A', 'B', 'C'], busy = {}, commission = {}, flex = true, cleanup = 0 }) {
  return buildDay({
    techs: techs.map(id => ({ id, name: id, commission_pct: 0.5 })), date: DATE, mode: 'fair_share', cleanup, flex,
    qualified: new Set(techs.map(t => `${t}:svc`)),
    shiftData: { overrides: techs.map(t => ({ tech_id: t, date: DATE, shifts: [{ start: '10:00', end: '19:00' }] })) },
    busy: new Map(techs.map(t => [t, busy[t] ?? []])),
    commission: new Map(techs.map(t => [t, commission[t] ?? 0])),
  })
}
const guest = techId => [{ lines: [{ serviceId: 'svc', duration: 60, price: 50, techId }] }]

test('a specific-tech request takes the slot a flexible "any" booking was holding, which moves to another tech', () => {
  const d = day({ busy: { A: [flexEntry('A', '14:00', '15:00')] } })
  const a = assignAt(d, guest('A'), m('14:00'))
  assert.equal(a[0].techId, 'A')
  const moves = planMoves(d, [{ techId: 'A', start: m('14:00'), end: m('15:00'), gi: 0 }])
  assert.equal(moves.length, 1)
  assert.equal(moves[0].from, 'A')
  assert.notEqual(moves[0].to, 'A')
})

test('with the switch off the same slot is simply taken', () => {
  const d = day({ flex: false, busy: { A: [flexEntry('A', '14:00', '15:00')] } })
  assert.equal(assignAt(d, guest('A'), m('14:00')), null)
})

test('a fixed (specific-tech) booking never moves', () => {
  const d = day({ busy: { A: [fixed('14:00', '15:00')] } })
  assert.equal(assignAt(d, guest('A'), m('14:00')), null)
  assert.equal(relocate(d, 'A', { start: m('14:00'), end: m('15:00') }), null)
})

test('nobody else free: the flexible booking stays and the slot is taken', () => {
  const d = day({ techs: ['A', 'B'], busy: { A: [flexEntry('A', '14:00', '15:00')], B: [fixed('13:30', '15:30')] } })
  assert.equal(assignAt(d, guest('A'), m('14:00')), null)
})

test('a flexible booking only moves to a tech who can do that service', () => {
  const d = day({ techs: ['A', 'B'], busy: { A: [flexEntry('A', '14:00', '15:00')] } })
  d.qualified.delete('B:svc')
  assert.equal(relocate(d, 'A', { start: m('14:00'), end: m('15:00') }), null)
})

test('a two-service flexible visit moves together', () => {
  const g = 'apX:0:A'
  const d = day({ busy: { A: [
    { start: m('14:00'), end: m('15:00'), kind: 'appt', flex: { group: g, itemId: 'i1', serviceId: 'svc', addon: false } },
    { start: m('15:00'), end: m('15:30'), kind: 'appt', flex: { group: g, itemId: 'i2', serviceId: 'addon', addon: true } },
  ] } })
  const mv = relocate(d, 'A', { start: m('14:00'), end: m('15:00') })
  assert.equal(mv.length, 1)
  assert.deepEqual(mv[0].itemIds.sort(), ['i1', 'i2'])
  assert.equal(mv[0].end, m('15:30'))
})

test('a new "any" booking packs next to an existing one instead of opening a new gap', () => {
  // B already has 11:00-12:00. A new hour at 12:00 goes to B (snug), not to the empty A / C.
  const d = day({ busy: { B: [fixed('11:00', '12:00')] }, commission: { B: 80 } })
  assert.equal(assignAt(d, guest(null), m('12:00'))[0].techId, 'B')
})

test('packing wins over fairness; with equal snugness the least commission wins', () => {
  const none = day({ commission: { A: 50, B: 10, C: 30 } })
  assert.equal(assignAt(none, guest(null), m('12:00'))[0].techId, 'B')
})

test('an "any" request prefers a tech nobody has to be moved for', () => {
  const d = day({ busy: { A: [flexEntry('A', '14:00', '15:00')] } })
  assert.notEqual(assignAt(d, guest(null), m('14:00'))[0].techId, 'A')
})

test('availability: the slot a flexible booking holds is still offered to a client who wants that tech', () => {
  const d = day({ techs: ['A', 'B'], busy: { A: [flexEntry('A', '14:00', '15:00')] } })
  const starts = findStartTimes(d, guest('A'), { interval: 60 }).map(s => s.start)
  assert.ok(starts.includes(m('14:00')))
})

test('tightness: zero when the booking sits exactly between two others', () => {
  const d = day({ busy: { A: [fixed('10:00', '11:00'), fixed('12:00', '13:00')] } })
  assert.equal(tightness(d, 'A', m('11:00'), m('12:00')), 0)
})
