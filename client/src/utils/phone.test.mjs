import test from 'node:test'
import assert from 'node:assert/strict'
import { splitPhone, joinPhone, formatNational, normalizePhone, phoneComplete, displayPhone } from './phone.mjs'
import { formatPhone, phoneDigits } from './calculations.js'

test('+1: a plain 10-digit number is stored in the old format', () => {
  assert.equal(joinPhone('1', '4165550101'), '1 416-555-0101')
  assert.equal(joinPhone('1', '14165550101'), '1 416-555-0101') // typed the 1 anyway
  assert.equal(formatNational('1', '1416'), '416')
  assert.equal(formatNational('1', '4165550101'), '416-555-0101')
})

test('old stored numbers read back as +1', () => {
  for (const v of ['1 416-555-0101', '4165550101', '(416) 555-0101', '+1 416 555 0101', '14165550101']) {
    assert.deepEqual(splitPhone(v), { cc: '1', national: '4165550101' }, v)
    assert.equal(normalizePhone(v), '1 416-555-0101', v)
  }
  assert.deepEqual(splitPhone('1 41'), { cc: '1', national: '41' }) // still typing
})

test('other country codes', () => {
  assert.equal(joinPhone('44', '07911 123456'), '+44 07911123456')
  assert.deepEqual(splitPhone('+44 7911123456'), { cc: '44', national: '7911123456' })
  assert.deepEqual(splitPhone('+447911123456'), { cc: '44', national: '7911123456' })
  assert.equal(normalizePhone('+84 912345678'), '+84 912345678')
  assert.equal(formatPhone('+44 7911123456'), '+44 7911123456')
  assert.equal(displayPhone('+852 91234567'), '+852 91234567')
  assert.equal(phoneDigits('+44 7911123456'), '7911123456')
})

test('completeness', () => {
  assert.equal(phoneComplete('1 416-555-010'), false)
  assert.equal(phoneComplete('1 416-555-0101'), true)
  assert.equal(phoneComplete('+44 12345'), false)
  assert.equal(phoneComplete('+44 123456'), true)
  assert.equal(normalizePhone(''), null)
  assert.equal(joinPhone('1', ''), '')
})
