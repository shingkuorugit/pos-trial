import test from 'node:test'
import assert from 'node:assert/strict'
import { addDaysStr, hasVariance, closeStatus, summarizeStatus } from './closeStatus.mjs'

const base = { today: '2026-12-11', from: '2026-10-12' }

test('addDaysStr crosses month and year ends', () => {
  assert.equal(addDaysStr('2026-12-11', -60), '2026-10-12')
  assert.equal(addDaysStr('2026-01-01', -1), '2025-12-31')
  assert.equal(addDaysStr('2026-02-28', 1), '2026-03-01')
})

test('a past day with sales and no close is red; today never is', () => {
  const m = closeStatus({ ...base, slipDates: ['2026-12-09', '2026-12-11'], closes: [] })
  assert.equal(m.get('2026-12-09'), 'red')
  assert.equal(m.has('2026-12-11'), false)
})

test('a day with no sales is never flagged, closed or not', () => {
  const m = closeStatus({ ...base, slipDates: [], closes: [] })
  assert.equal(m.size, 0)
})

test('a closed day is clear, or yellow when it has a variance', () => {
  const m = closeStatus({
    ...base, slipDates: ['2026-12-08', '2026-12-09'],
    closes: [{ date: '2026-12-08', variance_cash: 0 }, { date: '2026-12-09', variance_cash: -3.5 }],
  })
  assert.equal(m.has('2026-12-08'), false)
  assert.equal(m.get('2026-12-09'), 'yellow')
})

test('today can be yellow once closed with a difference', () => {
  const m = closeStatus({ ...base, slipDates: ['2026-12-11'], closes: [{ date: '2026-12-11', variance_credit: 1 }] })
  assert.equal(m.get('2026-12-11'), 'yellow')
})

test('days before the look-back window are ignored', () => {
  const m = closeStatus({ ...base, slipDates: ['2026-09-01'], closes: [] })
  assert.equal(m.size, 0)
})

test('the latest close row for a date wins', () => {
  const m = closeStatus({
    ...base, slipDates: ['2026-12-09'],
    closes: [
      { date: '2026-12-09', closed_at: '2026-12-09T20:00:00Z', variance_cash: 5 },
      { date: '2026-12-09', closed_at: '2026-12-10T09:00:00Z', variance_cash: 0 },
    ],
  })
  assert.equal(m.has('2026-12-09'), false)
})

test('hasVariance ignores rounding dust and missing columns', () => {
  assert.equal(hasVariance({ variance_cash: 0.001 }), false)
  assert.equal(hasVariance({}), false)
  assert.equal(hasVariance({ variance_gift_card: '2.00' }), true)
})

test('summarizeStatus lists each colour newest first', () => {
  const m = new Map([['2026-12-01', 'red'], ['2026-12-05', 'red'], ['2026-12-03', 'yellow']])
  assert.deepEqual(summarizeStatus(m), { red: ['2026-12-05', '2026-12-01'], large: [], yellow: ['2026-12-03'] })
})

test('a closed day off by more than the limit is large, otherwise yellow; 0 turns it off', async () => {
  const { varianceSize, varianceLimit } = await import('./closeStatus.mjs')
  const closes = [
    { date: '2026-12-08', variance_cash: -4 },
    { date: '2026-12-09', variance_cash: 8, variance_credit: -6 },   // 14 in total
    { date: '2026-12-10', variance_cash: 10 },                       // exactly the limit: not larger
  ]
  const slipDates = closes.map(c => c.date)
  const m = closeStatus({ ...base, slipDates, closes, limit: 10 })
  assert.equal(m.get('2026-12-08'), 'yellow')
  assert.equal(m.get('2026-12-09'), 'large')
  assert.equal(m.get('2026-12-10'), 'yellow')
  assert.equal(closeStatus({ ...base, slipDates, closes, limit: 0 }).get('2026-12-09'), 'yellow')
  assert.equal(closeStatus({ ...base, slipDates, closes, limit: 25 }).get('2026-12-09'), 'yellow')
  assert.equal(varianceSize(closes[1]), 14)
  assert.equal(varianceLimit(undefined), 10)
  assert.equal(varianceLimit('25'), 25)
  assert.equal(varianceLimit(0), 0)
  assert.deepEqual(summarizeStatus(m).large, ['2026-12-09'])
})
