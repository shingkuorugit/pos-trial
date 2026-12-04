import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAddonResolver } from './addons.mjs'

const categories = [
  { id: 'c-man', name: 'Manicure', is_addon: false, sort_order: 0 },
  { id: 'c-art', name: 'Nail Art', is_addon: true, sort_order: 2 },
  { id: 'c-len', name: 'Length', is_addon: true, sort_order: 1 },
  { id: 'c-pol', name: 'Polish', is_addon: true, also_main: true, sort_order: 3 },
]
const svc = (id, name, category, extra = {}) => ({ id, name, category, is_active: true, ...extra })
const services = [
  svc('gel', 'Gel Manicure', 'Manicure', { exclusive_group: 'Hands' }),
  svc('acr', 'Acrylic', 'Manicure', { exclusive_group: 'Hands' }),
  svc('basic', 'Basic Manicure', 'Manicure'),
  svc('art1', 'Art per nail', 'Nail Art', { sort_order: 1 }),
  svc('art2', 'Chrome', 'Nail Art', { sort_order: 2 }),
  svc('len', 'Extra length', 'Length'),
  svc('chg', 'Polish change', 'Polish'),
  svc('off', 'Retired add-on', 'Nail Art', { is_active: false }),
]
const offers = [
  { main_category_id: 'c-man', addon_category_id: 'c-art' },
  { main_category_id: 'c-man', addon_category_id: 'c-len' },
]
const exclusions = [{ main_category_id: 'c-man', addon_service_id: 'art2' }]
const r = buildAddonResolver({ services, categories, offers, exclusions })
const ids = list => list.map(s => s.id)

test('add-on status comes from the category', () => {
  assert.equal(r.isAddon(services[3]), true)
  assert.equal(r.isAddon(services[0]), false)
})

test('mains are non-add-on services plus "also main" add-ons, in menu order', () => {
  assert.deepEqual(ids(r.mains()), ['acr', 'basic', 'gel', 'chg'])
})

test('dual service can be gated on a tech', () => {
  assert.deepEqual(ids(r.mains(s => s.id !== 'chg')), ['acr', 'basic', 'gel'])
})

test('add-ons: offered categories, exclusions and inactive services removed, category order first', () => {
  assert.deepEqual(ids(r.addonsFor(services[0])), ['len', 'art1'])
})

test('a main whose category offers nothing, or an add-on, has no add-ons', () => {
  assert.deepEqual(r.addonsFor(services[3]), [])
  const bare = buildAddonResolver({ services, categories, offers: [], exclusions: [] })
  assert.deepEqual(bare.addonsFor(services[0]), [])
})

test('exclusive_group clash is detected against picked mains', () => {
  assert.equal(r.clashWith(services[1], [services[0]]).id, 'gel')
  assert.equal(r.clashWith(services[2], [services[0]]), null)
  assert.equal(r.clashWith(services[0], [services[0]]), null)
})

test('a category with no row falls back to the name guess', () => {
  const x = buildAddonResolver({ services: [svc('a', 'X', 'Add Ons'), svc('b', 'Y', 'Hair')], categories: [] })
  assert.equal(x.isAddon({ category: 'Add Ons' }), true)
  assert.deepEqual(ids(x.mains()), ['b'])
})
