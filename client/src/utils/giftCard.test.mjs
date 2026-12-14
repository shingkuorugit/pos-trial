import test from 'node:test'
import assert from 'node:assert/strict'
import { formatPhoneDigits, giftSaleError, isLegacyCard, filterGiftCards, giftTotals } from './giftCard.mjs'
import { computeSale } from './checkoutPay.mjs'

test('giftSaleError: amount, name and a full phone are all required', () => {
  assert.equal(giftSaleError({ amount: 0, buyerName: 'Ann', buyerPhone: '4165550100' }), 'gs_errAmount')
  assert.equal(giftSaleError({ amount: 50, buyerName: ' ', buyerPhone: '4165550100' }), 'gs_errName')
  assert.equal(giftSaleError({ amount: 50, buyerName: 'Ann', buyerPhone: '41655' }), 'gs_errPhone')
  assert.equal(giftSaleError({ amount: 50, buyerName: 'Ann', buyerPhone: '416-555-0100' }), null)
})
test('formatPhoneDigits', () => {
  assert.equal(formatPhoneDigits('4165550100'), '416-555-0100')
  assert.equal(formatPhoneDigits('41655'), '416-55')
})
test('isLegacyCard: only 7-8 digit numbers are the new format', () => {
  assert.equal(isLegacyCard('12345678'), false)
  assert.equal(isLegacyCard('1234567'), false)
  assert.equal(isLegacyCard('123456'), true)
})
test('filterGiftCards: by status and by number / buyer / phone', () => {
  const cards = [
    { code: '78025970', status: 'sold', buyer_name: 'Ann Lee', buyer_phone: '416-555-0100' },
    { code: '12345674', status: 'redeemed', buyer_name: 'Bo', buyer_phone: '' },
  ]
  assert.equal(filterGiftCards(cards, { status: 'sold' }).length, 1)
  assert.equal(filterGiftCards(cards, { q: 'ann' }).length, 1)
  assert.equal(filterGiftCards(cards, { q: '4165550100' }).length, 1)
  assert.equal(filterGiftCards(cards, { q: '1234' })[0].code, '12345674')
})
test('giftTotals: voided cards are ignored, balances still owed are summed', () => {
  const t = giftTotals([
    { status: 'sold', original_amount: 100, remaining_balance: 100 },
    { status: 'partial', original_amount: 50, remaining_balance: 20 },
    { status: 'redeemed', original_amount: 30, remaining_balance: 0 },
    { status: 'void', original_amount: 999, remaining_balance: 0 },
  ])
  assert.deepEqual(t, { count: 3, sold: 180, owed: 120 })
})
test('computeSale: a gift card sold is money to collect, but not taxed and not part of the service total', () => {
  const s = computeSale({ subtotal: 0, taxRate: 0.13, giftSale: 50, pays: [{ method: 'cash', base: 50, tip: 0 }] })
  assert.equal(s.tax, 0); assert.equal(s.total, 0); assert.equal(s.billDue, 50); assert.equal(s.remaining, 0); assert.equal(s.payment.cash, 50); assert.equal(s.grandTotal, 50)
  const mixed = computeSale({ subtotal: 100, taxRate: 0.13, giftSale: 50 })
  assert.equal(mixed.billDue, 163)
})
