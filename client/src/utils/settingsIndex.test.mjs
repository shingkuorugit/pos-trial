import test from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_INDEX, SETTINGS_PAGES, searchSettings } from './settingsIndex.mjs'

test('every entry points at a real settings page (and tab), has en + vi, unique id', () => {
  const ids = new Set()
  for (const e of SETTINGS_INDEX) {
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`); ids.add(e.id)
    const page = SETTINGS_PAGES[e.to]
    assert.ok(page, `${e.id}: unknown page ${e.to}`)
    if (e.tab) assert.ok(page.tabs?.includes(e.tab), `${e.id}: unknown tab ${e.tab} on ${e.to}`)
    else assert.ok(!page.tabs || ['/admin/checkout', '/admin/emails'].includes(e.to) === false || e.tab, `${e.id}: page has tabs, entry needs one`)
    assert.ok(e.en && e.vi, `${e.id}: needs en + vi`)
  }
})
test('every page is searchable at least once', () => {
  for (const to of Object.keys(SETTINGS_PAGES)) assert.ok(SETTINGS_INDEX.some(e => e.to === to), `no entry for ${to}`)
})
test('search finds settings on other pages, with a tab link', () => {
  const r = searchSettings('tax')
  assert.equal(r[0].link, '/admin/checkout?tab=payments')
  assert.ok(searchSettings('hst').some(e => e.id === 'tax-rate'))
  assert.ok(searchSettings('loyalty reset').some(e => e.id === 'loyalty-reset'))
})
test('walk-in only settings are hidden while that checkout is off; Vietnamese labels', () => {
  assert.ok(searchSettings('tech pins', { walkinOn: true }).some(e => e.id === 'tech-pins'))
  assert.ok(!searchSettings('tech pins', { walkinOn: false }).some(e => e.id === 'tech-pins'))
  assert.equal(searchSettings('thue', { lang: 'vi' })[0].label, 'Thuế')
  assert.deepEqual(searchSettings('   '), [])
})
