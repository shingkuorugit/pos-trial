import test from 'node:test'
import assert from 'node:assert/strict'
import { pressKey, padKeyFor } from './keypad.mjs'
import { emptyCart, addGroup, removeGroup, groupsOf, subtotalOf, sanitizeCart, setLinePrice, setDiscount, discountOf, setClient, setCustomerName, nameOf } from './checkoutCart.mjs'

test('keypad: digits, decimals, back, clear', () => {
  let v = ''
  for (const k of ['0', '0', '4', '5', '.', '5', '0', '9']) v = pressKey(v, k)
  assert.equal(v, '45.50')
  assert.equal(pressKey('45.50', 'back'), '45.5')
  assert.equal(pressKey('', '.'), '0.')
  assert.equal(pressKey('1.5', '.'), '1.5')
  assert.equal(pressKey('9', 'clear'), '')
})

test('keypad: PIN mode has no dot and caps length', () => {
  let v = ''
  for (const k of ['1', '.', '2', '3', '4', '5']) v = pressKey(v, k, { decimal: false, maxLen: 4 })
  assert.equal(v, '1234')
})

test('cart: groups, totals and removing a main removes its add-ons', () => {
  let c = emptyCart()
  c = addGroup(c, 't1', { service: { id: 'gel' }, price: 45 }, [{ service: { id: 'art' }, price: 10.5 }])
  c = addGroup(c, 't2', { service: { id: 'ped' }, price: 40 })
  assert.equal(subtotalOf(c), 95.5)
  const g = groupsOf(c)
  assert.equal(g.length, 2)
  assert.equal(g[0].addons.length, 1)
  c = removeGroup(c, g[0].main.id)
  assert.equal(c.lines.length, 1)
  assert.equal(subtotalOf(c), 40)
})

test('sanitizeCart drops junk', () => {
  assert.deepEqual(sanitizeCart(null), { lines: [], discount: null, client: null, customerName: '', appointmentId: null })
  assert.equal(sanitizeCart({ lines: [{ id: 'a', techId: 't', serviceId: 's', price: '12' }, { id: 5 }] }).lines.length, 1)
})

test('cart: price change, discount (fixed / percent, capped), client', () => {
  let c = addGroup(emptyCart(), 't1', { service: { id: 'gel' }, price: 40 })
  c = setLinePrice(c, c.lines[0].id, 30)
  assert.equal(subtotalOf(c), 30)
  c = setDiscount(c, { mode: 'percent', value: 10, reason: 'Senior' })
  assert.equal(discountOf(c), 3)
  c = setDiscount(c, { mode: 'fixed', value: 99 })
  assert.equal(discountOf(c), 30)
  assert.equal(setDiscount(c, { mode: 'fixed', value: 0 }).discount, null)
  c = setClient(c, { id: 'c1', name: 'Hoa' })
  assert.deepEqual(sanitizeCart(JSON.parse(JSON.stringify(c))).client, { id: 'c1', name: 'Hoa' })
  assert.equal(removeGroup(c, c.lines[0].id).discount, null)
})

test('cart: typed name, client name wins, survives save/load', () => {
  let c = setCustomerName(emptyCart(), '  Hoa  ')
  assert.equal(nameOf(c), 'Hoa')
  c = addGroup(c, 't1', { service: { id: 'gel' }, price: 40 })
  assert.equal(sanitizeCart(JSON.parse(JSON.stringify(c))).customerName, 'Hoa')
  assert.equal(nameOf(setClient(c, { id: 'c9', name: 'Lan Tran' })), 'Lan Tran')
  assert.equal(nameOf(setCustomerName(c, '')), '')
})

test('void rules: undo is free for one minute, reasons map to English text', async () => {
  const { undoNeedsCode, FREE_UNDO_MS, reasonText, VOID_REASONS } = await import('./voidReasons.mjs')
  assert.equal(undoNeedsCode(1000, 1000 + FREE_UNDO_MS), false)
  assert.equal(undoNeedsCode(1000, 1000 + FREE_UNDO_MS + 1), true)
  assert.equal(reasonText('left'), 'Customer left')
  assert.equal(reasonText('nope'), 'Other')
  assert.equal(VOID_REASONS.length, 4)
})

test('physical keyboard keys map to pad keys (number row and numpad both send digits)', () => {
  assert.equal(padKeyFor('7'), '7')
  assert.equal(padKeyFor('.'), '.')
  assert.equal(padKeyFor(','), '.')
  assert.equal(padKeyFor('.', { decimal: false }), null)
  assert.equal(padKeyFor('Backspace'), 'back')
  assert.equal(padKeyFor('Delete'), 'clear')
  assert.equal(padKeyFor('a'), null)
  assert.equal(padKeyFor('Enter'), null)
})
