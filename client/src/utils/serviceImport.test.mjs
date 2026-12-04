import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTemplateSheets, buildExportSheets, parseServiceSheets, buildPlan, applyPlan, SERVICE_HEADERS } from './serviceImport.mjs'
import { STARTER_MENU } from './starterMenu.mjs'

const priced = sheets => ({ ...sheets, services: sheets.services.map((r, i) => (i === 0 ? r : r.map((c, j) => (j === 2 ? 10 : c)))) })
const codes = plan => plan.warnings.map(w => w.code)

test('template: has the 3 sheets and round-trips into a correct plan', () => {
  const t = buildTemplateSheets()
  assert.deepEqual(t.services[0], SERVICE_HEADERS)
  assert.equal(t.services.length, STARTER_MENU.length + 1)
  assert.ok(t.readme.length > 5)
  const plan = buildPlan(parseServiceSheets(priced(t)), {})
  assert.equal(plan.counts.newServices, STARTER_MENU.length)
  assert.equal(plan.fresh, true)
  const by = n => plan.categories.find(c => c.name === n)
  assert.equal(by('Add Ons').type, 'addon')
  assert.equal(by('Manicure').type, 'main')
  assert.deepEqual(by('Manicure').offers, ['Add Ons'])
  assert.equal(by('Manicure').offersSource, 'sheet')
  const acr = plan.services.find(s => s.name === 'Acrylic Full Set')
  assert.equal(acr.group, 'Nail set'); assert.equal(acr.duration, 75)
  assert.equal(plan.services.find(s => s.name === 'Gel Manicure').nameVi, 'Sơn gel móng tay')
})

test('blank prices are skipped, not invented', () => {
  const plan = buildPlan(parseServiceSheets(buildTemplateSheets()), {})
  assert.equal(plan.counts.newServices, 0)
  assert.equal(plan.counts.skipped, STARTER_MENU.length)
  assert.equal(plan.services[0].reason, 'noPrice')
})

test('no Categories sheet: add-on categories are guessed from names, mains offer them all', () => {
  const rows = [['Name', 'Category', 'Price'], ['Gel', 'Manicure', 40], ['Art', 'Add Ons', 5], ['Chrome', 'Nail Art Add-Ons', 8], ['Removal', 'Extras', 10]]
  const plan = buildPlan(parseServiceSheets({ services: rows }), {})
  const by = n => plan.categories.find(c => c.name === n)
  assert.equal(by('Add Ons').type, 'addon'); assert.equal(by('Add Ons').typeSource, 'guessed')
  assert.equal(by('Nail Art Add-Ons').type, 'addon')
  assert.ok(codes(plan).includes('looksAddon'))
  assert.equal(by('Manicure').type, 'main')
  assert.deepEqual(by('Manicure').offers, ['Add Ons', 'Nail Art Add-Ons'])
  assert.equal(by('Manicure').offersSource, 'default')
  assert.equal(by('Extras').type, 'main')
})

test('headers: any order, synonyms, title rows above, quick prices, yes/no, price words', () => {
  const rows = [['My menu'], [], ['Service', 'Minutes', 'Cost', 'Service category', 'Online', 'Quick price', 'Active (yes/no)'],
    ['Gel', 7, '$45', 'Manicure', 'no', '10, 15; 20', 'yes'],
    ['Custom art', 1000, 'ask', 'Manicure', '', '', 'no'],
    ['Bad', 30, 'abc', 'Manicure'], ['NoCat', 30, 10, '']]
  const plan = buildPlan(parseServiceSheets({ services: rows }), {})
  const g = plan.services.find(s => s.name === 'Gel')
  assert.equal(g.price, 45); assert.equal(g.duration, 5); assert.equal(g.online, false); assert.deepEqual(g.quickPrices, [10, 15, 20])
  const c = plan.services.find(s => s.name === 'Custom art')
  assert.equal(c.price, 0); assert.equal(c.duration, 600); assert.equal(c.isActive, false)
  assert.equal(plan.services.find(s => s.name === 'Bad').reason, 'badPrice')
  assert.equal(plan.services.find(s => s.name === 'NoCat').reason, 'noCategory')
})

test('no header → error code; long description truncated with a warning', () => {
  assert.deepEqual(parseServiceSheets({ services: [['a', 'b'], [1, 2]] }).errors, [{ code: 'noHeader', args: {} }])
  const plan = buildPlan(parseServiceSheets({ services: [['Name', 'Category', 'Price', 'Description'], ['Gel', 'Mani', 5, 'x'.repeat(400)]] }), {})
  assert.equal(plan.services[0].description.length, 300)
  assert.ok(codes(plan).includes('longDescription'))
})

test('existing data: categories left alone, same name+category skipped, order appended', () => {
  const existing = { categories: [{ name: 'Manicure', is_addon: false, sort_order: 10 }], services: [{ name: 'gel', category: 'MANICURE', sort_order: 3 }], hasNameVi: true }
  const plan = buildPlan(parseServiceSheets({ services: [['Name', 'Category', 'Price'], ['Gel', 'Manicure', 40], ['Spa', 'Manicure', 60], ['Spa', 'manicure', 61]] }), existing)
  assert.equal(plan.fresh, false)
  assert.equal(plan.categories[0].isNew, false)
  assert.deepEqual(plan.services.map(s => s.status), ['exists', 'new', 'skip'])
  assert.equal(plan.services[2].reason, 'duplicateRow')
})

test('owner can change a guessed type in the preview; offers follow', () => {
  const parsed = parseServiceSheets({ services: [['Name', 'Category', 'Price'], ['Gel', 'Manicure', 40], ['Art', 'Decor', 5]] })
  const p1 = buildPlan(parsed, {})
  assert.equal(p1.categories.find(c => c.name === 'Decor').type, 'main')
  assert.deepEqual(p1.categories.find(c => c.name === 'Manicure').offers, [])
  const p2 = buildPlan(parsed, {}, { typeOverrides: { Decor: 'addon' } })
  assert.equal(p2.categories.find(c => c.name === 'Decor').typeSource, 'chosen')
  assert.deepEqual(p2.categories.find(c => c.name === 'Manicure').offers, ['Decor'])
})

test('Categories sheet: types, offers, hidden, exclusions, unknown names warned', () => {
  const sheets = {
    services: [['Name', 'Category', 'Price'], ['Gel', 'Hands', 40], ['Art', 'Extras', 5], ['Gems', 'Extras', 7], ['Polish', 'Colour', 9]],
    categories: [['Category', 'Type', 'Offers add-ons', 'Hidden online', 'Leave out these add-ons'],
      ['Hands', 'Main', 'Extras, Nope', 'no', 'Gems, Ghost'], ['Extras', 'Add-on'], ['Colour', 'Add-on + main', '', 'yes']],
  }
  const plan = buildPlan(parseServiceSheets(sheets), {})
  const by = n => plan.categories.find(c => c.name === n)
  assert.deepEqual(by('Hands').offers, ['Extras']); assert.deepEqual(by('Hands').exclude, ['Gems'])
  assert.equal(by('Colour').type, 'both'); assert.equal(by('Colour').hidden, true)
  assert.deepEqual(codes(plan).sort(), ['excludeUnknown', 'offerUnknown'])
})

function fakeApi(seed = {}) {
  const st = { cats: seed.cats ?? [], svcs: seed.svcs ?? [], settings: {}, offers: {}, excl: {}, calls: [] }
  let id = 0
  return { st, api: {
    ensureCategories: async names => { for (const n of names) if (!st.cats.find(c => c.name === n)) st.cats.push({ id: `c${++id}`, name: n, is_addon: false, sort_order: 0 }) },
    getCategories: async () => st.cats,
    saveCategory: async (cid, patch) => { Object.assign(st.cats.find(c => c.id === cid), patch) },
    addService: async row => { const r = { id: `s${++id}`, ...row }; st.svcs.push(r); return r },
    getServices: async () => st.svcs,
    setMainCategoryAddons: async (cid, ids) => { st.offers[cid] = ids },
    setCategoryExclusions: async (cid, ids) => { st.excl[cid] = ids },
    updateSettings: async o => Object.assign(st.settings, o),
  } }
}

test('apply: categories, services, offers, exclusions, order — and name_vi only when the column exists', async () => {
  const sheets = {
    services: [['Name', 'Category', 'Price', 'Vietnamese name', 'Pick-one group'], ['Gel', 'Hands', 40, 'Sơn gel', 'G'], ['Art', 'Extras', 5, 'Vẽ', 'G'], ['Gems', 'Extras', 7, '', '']],
    categories: [['Category', 'Type', 'Offers add-ons', 'Leave out these add-ons'], ['Hands', 'Main', 'Extras', 'Gems'], ['Extras', 'Add-on']],
  }
  for (const hasNameVi of [true, false]) {
    const { st, api } = fakeApi()
    const plan = buildPlan(parseServiceSheets(sheets), { hasNameVi })
    const res = await applyPlan(plan, api, {})
    assert.equal(res.addedServices, 3); assert.equal(res.addedCategories, 2); assert.deepEqual(res.failed, [])
    const hands = st.cats.find(c => c.name === 'Hands'), extras = st.cats.find(c => c.name === 'Extras')
    assert.equal(hands.is_addon, false); assert.equal(extras.is_addon, true)
    assert.ok(hands.sort_order < extras.sort_order)
    assert.deepEqual(st.offers[hands.id], [extras.id])
    assert.deepEqual(st.excl[hands.id], [st.svcs.find(s => s.name === 'Gems').id])
    assert.equal(st.svcs.find(s => s.name === 'Gel').exclusive_group, 'G')
    assert.equal(st.svcs.find(s => s.name === 'Art').exclusive_group, null)       // add-ons never carry a pick-one group
    assert.equal('name_vi' in st.svcs.find(s => s.name === 'Gel'), hasNameVi)
    assert.deepEqual(JSON.parse(st.settings.booking_category_order), ['Hands', 'Extras'])
  }
})

test('apply: a salon that already has a menu keeps its saved order; failures are reported, not fatal', async () => {
  const { st, api } = fakeApi({ cats: [{ id: 'x', name: 'Old', is_addon: false, sort_order: 50 }], svcs: [{ id: 'o', name: 'Old svc', category: 'Old', sort_order: 4 }] })
  const real = api.addService
  api.addService = async row => { if (row.name === 'Boom') throw new Error('db said no'); return real(row) }
  const existing = { categories: st.cats, services: st.svcs }
  const plan = buildPlan(parseServiceSheets({ services: [['Name', 'Category', 'Price'], ['Boom', 'Old', 1], ['Fine', 'Old', 2], ['New one', 'Fresh', 3]] }), existing)
  const res = await applyPlan(plan, api, existing)
  assert.equal(res.addedServices, 2); assert.deepEqual(res.failed.map(f => f.name), ['Boom'])
  assert.equal(st.svcs.find(s => s.name === 'Fine').sort_order, 6) // Boom took slot 5; gaps are harmless
  assert.equal(st.cats.find(c => c.name === 'Fresh').sort_order, 60)
  assert.equal(st.settings.booking_category_order, undefined)
})

test('export: saved menu → same sheets → imports back as the same menu (backup round trip)', () => {
  const categories = [
    { id: 'c2', name: 'Add Ons', is_addon: true, also_main: false, hidden_online: false, sort_order: 20 },
    { id: 'c1', name: 'Manicure', is_addon: false, hidden_online: false, sort_order: 10 },
    { id: 'c3', name: 'Secret', is_addon: false, hidden_online: true, sort_order: 30 },
  ]
  const services = [
    { id: 's3', name: 'Chrome', category: 'Add Ons', price: 8, duration_min: 10, sort_order: 0, is_active: true, bookable_online: true },
    { id: 's2', name: 'Acrylic', category: 'Manicure', price: 60, duration_min: 90, sort_order: 1, exclusive_group: 'Hands', description: 'Strong', is_active: true, bookable_online: true },
    { id: 's1', name: 'Gel', category: 'Manicure', price: 45, duration_min: 60, sort_order: 0, exclusive_group: 'Hands', is_active: false, bookable_online: false, quick_prices: [] },
    { id: 's4', name: 'Custom art', category: 'Manicure', price: 0, duration_min: 30, sort_order: 2, quick_prices: [5, 10], is_active: true, bookable_online: true },
    { id: 's5', name: 'Lost', category: 'No row yet', price: 5, duration_min: 30, is_active: true, bookable_online: true },
  ]
  const out = buildExportSheets({ categories, services, mainAddons: [{ main_category_id: 'c1', addon_category_id: 'c2' }], exclusions: [{ main_category_id: 'c1', addon_service_id: 's3' }] })
  assert.deepEqual(out.services[0], SERVICE_HEADERS)
  assert.deepEqual(out.services.slice(1).map(r => r[0]), ['Gel', 'Acrylic', 'Custom art', 'Chrome', 'Lost'], 'menu order: categories, then services; unknown category last')
  assert.deepEqual(out.services[1].slice(1), ['Manicure', 45, 60, '', '', 'Hands', 'no', 'no', ''])
  assert.deepEqual(out.categories.slice(1).map(r => r.slice(0, 2)), [['Manicure', 'Main'], ['Add Ons', 'Add-on'], ['Secret', 'Main']])
  assert.deepEqual(out.categories[1].slice(2), ['Add Ons', 'no', 'Chrome'])
  assert.equal(out.categories[3][3], 'yes')

  // import into an empty database: everything comes back, including inactive and ask-price services
  const plan = buildPlan(parseServiceSheets(out), {})
  assert.equal(plan.counts.newServices, 5)
  const by = n => plan.services.find(s => s.name === n)
  assert.equal(by('Gel').isActive, false); assert.equal(by('Gel').online, false); assert.equal(by('Gel').group, 'Hands')
  assert.equal(by('Custom art').price, 0); assert.deepEqual(by('Custom art').quickPrices, [5, 10])
  const cat = n => plan.categories.find(c => c.name === n)
  assert.equal(cat('Add Ons').type, 'addon'); assert.equal(cat('Secret').hidden, true)
  assert.deepEqual(cat('Manicure').offers, ['Add Ons']); assert.deepEqual(cat('Manicure').exclude, ['Chrome'])
  // …and into the same database it is a no-op
  const again = buildPlan(parseServiceSheets(out), { categories, services })
  assert.equal(again.counts.newServices, 0)
})
