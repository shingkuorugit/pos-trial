import test from 'node:test'
import assert from 'node:assert/strict'
import { newCode, codeHash, cleanCode, codeEmail, resetEmail, newLinkToken } from '../../../api/_lib/accountEmail.mjs'

test('newCode is six digits', () => {
  for (let i = 0; i < 50; i++) assert.match(newCode(), /^\d{6}$/)
})

test('codeHash depends on the row id and ignores spaces in the code', () => {
  assert.equal(codeHash('a', '123456'), codeHash('a', '123 456'))
  assert.notEqual(codeHash('a', '123456'), codeHash('b', '123456'))
  assert.notEqual(codeHash('a', '123456'), codeHash('a', '123457'))
})

test('cleanCode keeps only the first six digits', () => {
  assert.equal(cleanCode(' 12-34 56 78'), '123456')
  assert.equal(cleanCode(null), '')
})

test('codeEmail shows the code and escapes the salon name', () => {
  const e = codeEmail({ salonName: '<b>Nails</b>', code: '048213', purpose: 'verify' })
  assert.ok(e.subject.includes('048213'))
  assert.ok(e.text.includes('048213'))
  assert.ok(!e.html.includes('<b>Nails</b>'))
  assert.ok(e.html.includes('&lt;b&gt;Nails'))
})

test('resetEmail only links to http(s) addresses', () => {
  assert.ok(resetEmail({ salonName: 'S', url: 'https://book.example.ca/book/reset?t=abc' }).html.includes('href="https://book.example.ca/book/reset?t=abc"'))
  assert.ok(!resetEmail({ salonName: 'S', url: 'javascript:alert(1)' }).html.includes('javascript:'))
})

test('link tokens are long and unique', () => {
  assert.match(newLinkToken(), /^[a-f0-9]{64}$/)
  assert.notEqual(newLinkToken(), newLinkToken())
})
