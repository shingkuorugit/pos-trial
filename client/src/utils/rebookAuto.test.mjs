import test from 'node:test'
import assert from 'node:assert/strict'
import { pickRebookClients, fillRebook, weeksBetween, cleanAfterDays } from './rebookAuto.mjs'

const today = '2026-12-14'
const cl = (o = {}) => ({ name: 'Ann Lee', email: 'ann@x.com', marketing_opt_in: true, marketing_consent_source: null, ...o })
const base = () => ({ today, afterDays: 28, visits: [{ clientId: 'a', date: '2026-11-16', slipId: 's1' }], clients: new Map([['a', cl()]]) })

test('picks a client whose last visit was 28 days ago', () => {
  assert.deepEqual(pickRebookClients(base()).map(x => x.clientId), ['a'])
})
test('too recent, or older than the catch-up window, is skipped', () => {
  assert.equal(pickRebookClients({ ...base(), visits: [{ clientId: 'a', date: '2026-11-20' }] }).length, 0) // 24 days
  assert.equal(pickRebookClients({ ...base(), visits: [{ clientId: 'a', date: '2026-10-20' }] }).length, 0) // 55 days
  assert.equal(pickRebookClients({ ...base(), visits: [{ clientId: 'a', date: '2026-11-05' }] }).length, 1) // 39 days: catch-up
})
test('only the LAST visit counts', () => {
  const r = pickRebookClients({ ...base(), visits: [{ clientId: 'a', date: '2026-11-16' }, { clientId: 'a', date: '2026-12-05' }] })
  assert.equal(r.length, 0)
})
test('upcoming booking, already emailed, no email, unsubscribed are skipped', () => {
  assert.equal(pickRebookClients({ ...base(), upcoming: new Set(['a']) }).length, 0)
  assert.equal(pickRebookClients({ ...base(), sent: [{ clientId: 'a', visitDate: '2026-11-16', sentDate: '2026-12-10' }] }).length, 0)
  assert.equal(pickRebookClients({ ...base(), sent: [{ clientId: 'a', visitDate: '2026-10-01', sentDate: '2026-12-01' }] }).length, 0) // emailed within 28 days
  assert.equal(pickRebookClients({ ...base(), clients: new Map([['a', cl({ email: '' })]]) }).length, 0)
  assert.equal(pickRebookClients({ ...base(), includeAll: true, clients: new Map([['a', cl({ marketing_opt_in: false, marketing_consent_source: 'unsubscribe' })]]) }).length, 0)
})
test('implied consent only when the owner allows it', () => {
  const clients = new Map([['a', cl({ marketing_opt_in: false })]])
  assert.equal(pickRebookClients({ ...base(), clients }).length, 0)
  const r = pickRebookClients({ ...base(), clients, includeAll: true })
  assert.equal(r.length, 1)
  assert.equal(r[0].implied, true)
})
test('limit and order', () => {
  const visits = ['a', 'b', 'c'].map((id, i) => ({ clientId: id, date: `2026-11-1${6 - i}` }))
  const clients = new Map(visits.map(v => [v.clientId, cl({ name: v.clientId })]))
  const r = pickRebookClients({ today, afterDays: 28, visits, clients, max: 2 })
  assert.deepEqual(r.map(x => x.clientId), ['c', 'b'])
})
test('wording helpers', () => {
  assert.equal(fillRebook('Hi {first name}, {weeks} weeks, {service} at {salon}', { first: 'Ann', salon: 'S', weeks: 4, service: 'Gel' }), 'Hi Ann, 4 weeks, Gel at S')
  assert.equal(fillRebook('Hi {first name}', {}), 'Hi there')
  assert.equal(weeksBetween('2026-11-16', '2026-12-14'), 4)
  assert.equal(cleanAfterDays('3'), 7)
  assert.equal(cleanAfterDays('abc'), 28)
})
