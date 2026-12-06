import test from 'node:test'
import assert from 'node:assert/strict'
import { parseIdleMinutes, contactHidden, maskPhone, maskEmailAddress, IDLE_ROLES } from './security.mjs'

test('idle minutes: only sensible numbers turn it on', () => {
  assert.equal(parseIdleMinutes('30'), 30)
  assert.equal(parseIdleMinutes(''), 0)
  assert.equal(parseIdleMinutes(undefined), 0)
  assert.equal(parseIdleMinutes('abc'), 0)
  assert.equal(parseIdleMinutes('1'), 0)
  assert.equal(parseIdleMinutes('9999'), 0)
})

test('the shared receptionist / kiosk login is never timed out', () => {
  assert.deepEqual(IDLE_ROLES, ['owner', 'manager'])
})

test('contact details hide only for receptionist and tech, only when switched on', () => {
  assert.equal(contactHidden({ hide_client_contact: 'true' }, 'receptionist'), true)
  assert.equal(contactHidden({ hide_client_contact: 'true' }, 'tech'), true)
  assert.equal(contactHidden({ hide_client_contact: 'true' }, 'manager'), false)
  assert.equal(contactHidden({ hide_client_contact: 'true' }, 'owner'), false)
  assert.equal(contactHidden({ hide_client_contact: 'false' }, 'tech'), false)
  assert.equal(contactHidden({}, 'tech'), false)
  assert.equal(contactHidden(null, 'tech'), false)
})

test('masks keep just enough to recognise', () => {
  assert.equal(maskPhone('1 416-555-0101'), '•••-•••-0101')
  assert.equal(maskPhone(''), '')
  assert.equal(maskEmailAddress('jane@gmail.com'), 'j•••@gmail.com')
  assert.equal(maskEmailAddress(null), '')
})
