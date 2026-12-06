import test from 'node:test'
import assert from 'node:assert/strict'
import { newCode, codeHash, cleanCode, codeEmail, resetEmail, newLinkToken, alertEmail, maskEmail } from '../../../api/_lib/accountEmail.mjs'
import { isBreachedPassword } from '../../../api/_lib/clientAuth.mjs'
import { createHash } from 'node:crypto'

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

test('maskEmail hides most of the name', () => {
  assert.equal(maskEmail('jane@gmail.com'), 'j***@gmail.com')
})

test('alertEmail names the change and never shows the full new address', () => {
  const e = alertEmail({ salonName: 'Nails', kind: 'email_changed', newEmail: 'jane@gmail.com' })
  assert.ok(e.text.includes('j***@gmail.com'))
  assert.ok(!e.text.includes('jane@gmail.com'))
  assert.ok(alertEmail({ salonName: 'Nails', kind: 'password_changed' }).subject.includes('password'))
})

test('isBreachedPassword matches on the hash suffix only, and fails open', async () => {
  const sha = createHash('sha1').update('hunter2hunter2').digest('hex').toUpperCase()
  const found = async url => { assert.ok(url.endsWith(sha.slice(0, 5))); return { ok: true, text: async () => `0000000000000000000000000000000000A:0\r\n${sha.slice(5)}:42` } }
  assert.equal(await isBreachedPassword('hunter2hunter2', found), true)
  const padded = async () => ({ ok: true, text: async () => `${sha.slice(5)}:0\r\nFFFF:3` })
  assert.equal(await isBreachedPassword('hunter2hunter2', padded), false)
  assert.equal(await isBreachedPassword('x', async () => { throw new Error('down') }), false)
  assert.equal(await isBreachedPassword('x', async () => ({ ok: false })), false)
})
