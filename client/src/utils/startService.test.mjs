import test from 'node:test'
import assert from 'node:assert/strict'
import { planStart, findConflicts, findUnavailable, toItems, cartFromAppointment, floor5 } from './startService.mjs'
import { salonToUtc, techHasHours, techsWithoutHours } from './schedule.mjs'

const services = [
  { id: 'gel', name: 'Gel', duration_min: 45 }, { id: 'art', name: 'Art', duration_min: 15 }, { id: 'ped', name: 'Pedi', duration_min: 60 },
]
const cart = { lines: [
  { id: 'l1', techId: 'A', serviceId: 'gel', price: 40, parentId: null },
  { id: 'l2', techId: 'A', serviceId: 'art', price: 10, parentId: 'l1' },
  { id: 'l3', techId: 'B', serviceId: 'ped', price: 50, parentId: null },
] }
const D = '2026-12-03'
const at = min => salonToUtc(D, min).toISOString()

test('floor5', () => { assert.equal(floor5(603), 600); assert.equal(floor5(605), 605) })

test('plan: a tech\'s lines run back to back, techs in parallel', () => {
  const p = planStart({ cart, services, nowMin: 600 })
  assert.deepEqual(p.map(x => [x.techId, x.startMin, x.endMin]), [['A', 600, 645], ['A', 645, 660], ['B', 600, 660]])
  const items = toItems(p, D)
  assert.equal(items[0].start_at, at(600))
  assert.equal(items[1].end_at, at(660))
})

test('conflicts: later appointment, busy now, blocked time, none', () => {
  const plan = planStart({ cart, services, nowMin: 600 })
  const c1 = findConflicts({ plan, today: D, items: [{ tech_id: 'A', start_at: at(630), end_at: at(690) }] })
  assert.equal(c1.length, 1)
  assert.equal(c1[0].techId, 'A'); assert.equal(c1[0].kind, 'appointment'); assert.equal(c1[0].busyNow, false)
  const c2 = findConflicts({ plan, today: D, items: [{ tech_id: 'B', start_at: at(570), end_at: at(620) }] })
  assert.equal(c2[0].busyNow, true)
  const c3 = findConflicts({ plan, today: D, items: [], blocks: [{ tech_id: 'A', start_at: at(650), end_at: at(680) }] })
  assert.equal(c3[0].kind, 'blocked')
  assert.deepEqual(findConflicts({ plan, today: D, items: [{ tech_id: 'A', start_at: at(660), end_at: at(700) }, { tech_id: 'C', start_at: at(600), end_at: at(700) }] }), [])
})

test('cart from appointment: add-on rides on the tech\'s main; finished appointments refused', () => {
  const appt = { id: 'ap1', status: 'started', client_id: 'c1', customer_name: 'Hoa', items: [
    { id: 'i2', tech_id: 'A', service_id: 'art', price: 10, start_at: at(645), sort_order: 1, active: true },
    { id: 'i1', tech_id: 'A', service_id: 'gel', price: 40, start_at: at(600), sort_order: 0, active: true },
    { id: 'i3', tech_id: 'B', service_id: 'ped', price: 50, start_at: at(600), sort_order: 2, active: true },
  ] }
  const { cart: c } = cartFromAppointment(appt, { services, isAddon: s => s.id === 'art' })
  assert.equal(c.appointmentId, 'ap1')
  assert.equal(c.lines.length, 3)
  const art = c.lines.find(l => l.serviceId === 'art'), gel = c.lines.find(l => l.serviceId === 'gel')
  assert.equal(art.parentId, gel.id)
  assert.deepEqual(c.client, { id: 'c1', name: 'Hoa' })
  assert.equal(cartFromAppointment({ ...appt, status: 'completed' }, { services, isAddon: () => false }).error, 'gone')
  assert.equal(cartFromAppointment({ ...appt, items: [{ ...appt.items[0], service_id: 'zzz' }] }, { services, isAddon: () => false }).error, 'missingService')
})

// ── not working today ──────────────────────────────────────────────────────
test('findUnavailable: says why a tech is not working today', () => {
  const plan = [{ techId: 'A' }, { techId: 'B' }, { techId: 'C' }, { techId: 'D' }]
  const monday = '2026-12-07' // a Monday
  const wk = [{ day: 1, week: 1, start: '09:00', end: '17:00' }]
  const shiftData = {
    patterns: [
      { tech_id: 'A', start_date: '2026-01-05', end_date: null, repeat_weeks: 1, shifts: wk },
      { tech_id: 'B', start_date: '2026-01-05', end_date: null, repeat_weeks: 1, shifts: [{ day: 2, week: 1, start: '09:00', end: '17:00' }] },
      { tech_id: 'C', start_date: '2026-01-05', end_date: null, repeat_weeks: 1, shifts: wk },
    ],
    overrides: [],
    timeOff: [{ tech_id: 'C', start_date: monday, end_date: monday, reason: 'Vacation' }],
  }
  const r = findUnavailable({ plan, shiftData, today: monday })
  assert.deepEqual(r.map(x => [x.techId, x.kind]), [['B', 'dayOff'], ['C', 'time_off'], ['D', 'noHours']])
  assert.equal(r[1].reason, 'Vacation')
})

test('findUnavailable: working techs and a closed salon', () => {
  const day = '2026-12-07'
  const shiftData = { patterns: [{ tech_id: 'A', start_date: '2026-01-05', repeat_weeks: 1, shifts: [{ day: 1, week: 1, start: '09:00', end: '17:00' }] }], overrides: [], timeOff: [] }
  assert.deepEqual(findUnavailable({ plan: [{ techId: 'A' }], shiftData, today: day }), [])
  const closed = { ...shiftData, timeOff: [{ tech_id: null, start_date: day, end_date: day, reason: 'Holiday' }] }
  assert.deepEqual(findUnavailable({ plan: [{ techId: 'A' }], shiftData: closed, today: day }), [{ techId: 'A', kind: 'closed', reason: 'Holiday' }])
  // a one-day change with no shifts = day off, not "hours not set"
  const off = { ...shiftData, overrides: [{ tech_id: 'A', date: day, shifts: [] }] }
  assert.equal(findUnavailable({ plan: [{ techId: 'A' }], shiftData: off, today: day })[0].kind, 'dayOff')
})

test('findUnavailable: service running past the shift or past closing', () => {
  const day = '2026-12-07'
  const mk = (id, start, end) => ({ tech_id: id, start_date: '2026-01-05', repeat_weeks: 1, shifts: [{ day: 1, week: 1, start, end }] })
  const shiftData = { patterns: [mk('A', '09:00', '17:00'), mk('B', '09:00', '19:00')], overrides: [], timeOff: [] }
  const run = (techId, startMin, endMin) => findUnavailable({ plan: [{ techId, startMin, endMin }], shiftData, today: day })
  assert.deepEqual(run('A', 15 * 60, 16 * 60), []) // fits
  const r = run('A', 16 * 60 + 30, 17 * 60 + 30) // A's shift ends 17:00, B works later, so not "closing"
  assert.equal(r[0].kind, 'outsideShift'); assert.equal(r[0].shiftEnd, 17 * 60)
  assert.equal(run('B', 18 * 60 + 30, 19 * 60 + 30)[0].kind, 'afterClose') // past the latest shift end (19:00)
  assert.equal(run('A', 8 * 60, 9 * 60)[0].kind, 'outsideShift') // before the shift starts
})

test('techsWithoutHours: nobody can be booked without regular hours that are still running', () => {
  const day = '2026-12-07'
  const sh = [{ day: 1, week: 1, start: '09:00', end: '17:00' }]
  const patterns = [
    { tech_id: 'A', end_date: null, shifts: sh },
    { tech_id: 'B', end_date: '2026-06-30', shifts: sh },  // ended
    { tech_id: 'C', end_date: null, shifts: [] },          // nothing in it
  ]
  const techs = [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }, { id: 'C', name: 'C' }, { id: 'D', name: 'D' }, { id: 'E', name: 'E', is_active: false }]
  assert.deepEqual(techsWithoutHours(techs, patterns, day).map(x => x.id), ['B', 'C', 'D'])
  assert.equal(techHasHours(patterns, 'A', day), true)
})
