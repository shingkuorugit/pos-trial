import test from 'node:test'
import assert from 'node:assert/strict'
import { planStart, findConflicts, toItems, cartFromAppointment, floor5 } from './startService.mjs'
import { salonToUtc } from './schedule.mjs'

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
