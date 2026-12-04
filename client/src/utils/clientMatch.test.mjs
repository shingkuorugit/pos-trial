import test from 'node:test'
import assert from 'node:assert/strict'
import { matchClients } from './clientMatch.mjs'

const clients = [
  { id: '1', name: 'Nguyễn Thị Hoa', phone: '(416) 555-0101' },
  { id: '2', name: 'Hoa Tran', phone: '(647) 555-0199' },
  { id: '3', name: 'Linda Smith', phone: '(905) 555-0123' },
]

test('ignores accents and case, matches word starts', () => {
  assert.deepEqual(matchClients(clients, 'nguyen').map(c => c.id), ['1'])
  assert.deepEqual(matchClients(clients, 'HOA').map(c => c.id), ['2', '1'])   // starts-with first
  assert.deepEqual(matchClients(clients, 'tran hoa').map(c => c.id), ['2'])
})
test('too short or no match gives nothing', () => {
  assert.deepEqual(matchClients(clients, 'h'), [])
  assert.deepEqual(matchClients(clients, 'zzz'), [])
})
test('digits search the phone number', () => {
  assert.deepEqual(matchClients(clients, '0123').map(c => c.id), ['3'])
})
test('limit', () => {
  assert.equal(matchClients(clients, 'ho', 1).length, 1)
})
