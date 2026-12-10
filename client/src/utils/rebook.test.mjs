import test from 'node:test'
import assert from 'node:assert/strict'
import { visitToItems, visitTech, rebookLink, parseRebook, lastRebookable, sinceText, firstOpenings } from './rebook.mjs'

const services = [
  { id: 'gel', isMain: true, isAddon: false, addonIds: ['art', 'para'] },
  { id: 'pedi', isMain: true, isAddon: false, addonIds: ['para'] },
  { id: 'art', isMain: false, isAddon: true, addonIds: [] },
  { id: 'para', isMain: false, isAddon: true, addonIds: [] },
]
const techs = [
  { id: 'vina', serviceIds: ['gel', 'pedi'] },
  { id: 'cece', serviceIds: ['pedi'] },
]

test('a visit becomes mains with their add-ons; gone services are dropped', () => {
  const lines = [{ serviceId: 'gel', techId: 'vina' }, { serviceId: 'art', techId: 'vina' }, { serviceId: 'old', techId: 'vina' }, { serviceId: 'pedi', techId: 'vina' }]
  assert.deepEqual(visitToItems(lines, services), [{ mainId: 'gel', addonIds: ['art'] }, { mainId: 'pedi', addonIds: [] }])
  // an add-on not offered by the main before it is skipped
  assert.deepEqual(visitToItems([{ serviceId: 'pedi' }, { serviceId: 'art' }], services), [{ mainId: 'pedi', addonIds: [] }])
})

test('tech kept only when one tech did it all and still can', () => {
  const items = [{ mainId: 'gel', addonIds: [] }]
  assert.equal(visitTech([{ techId: 'vina' }], items, techs), 'vina')
  assert.equal(visitTech([{ techId: 'cece' }], items, techs), null) // cece doesn't do gel
  assert.equal(visitTech([{ techId: 'vina' }, { techId: 'cece' }], items, techs), null)
  assert.equal(visitTech([{ techId: 'gone' }], items, techs), null)
})

test('link round trip', () => {
  const items = [{ mainId: 'gel', addonIds: ['art'] }, { mainId: 'pedi', addonIds: [] }]
  const url = rebookLink({ items, techId: 'vina', date: '2026-12-18', start: 960 })
  assert.equal(url, '/book?svc=gel%7Eart%2Cpedi&tech=vina&date=2026-12-18&start=960')
  assert.deepEqual(parseRebook(url.slice(5), services, techs), { items, techId: 'vina', slot: { date: '2026-12-18', start: 960 } })
  assert.equal(rebookLink({}), '/book')
})

test('parse ignores bad input and unqualified techs', () => {
  assert.equal(parseRebook('svc=nope', services, techs), null)
  assert.deepEqual(parseRebook('svc=gel~para~bogus&tech=cece&date=bad&start=1', services, techs),
    { items: [{ mainId: 'gel', addonIds: ['para'] }], techId: null, slot: null })
  // tech only (from "Your nail techs → Book")
  assert.deepEqual(parseRebook('tech=cece', services, techs), { items: [], techId: 'cece', slot: null })
})

test('latest rebookable visit, time since, openings', () => {
  const history = [{ date: '2026-12-01', services: [{ serviceId: 'old' }] }, { date: '2026-11-19', services: [{ serviceId: 'gel', techId: 'vina' }] }]
  const r = lastRebookable(history, services, techs)
  assert.equal(r.visit.date, '2026-11-19')
  assert.equal(r.techId, 'vina')
  assert.equal(sinceText('2026-11-19', '2026-12-10'), '3 weeks')
  assert.equal(sinceText('2026-12-09', '2026-12-10'), '1 day')
  assert.equal(sinceText('2026-08-01', '2026-12-10'), '4 months')
  assert.deepEqual(firstOpenings({ '2026-12-12': [{ start: 690 }, { start: 900 }], '2026-12-11': [{ start: 960 }] }, 2),
    [{ date: '2026-12-11', start: 960 }, { date: '2026-12-12', start: 690 }])
})
