import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDemoClose, daysToClose } from './demoClose.mjs'

const slip = (id, p, tips = [], extra = {}) => ({ id, payment_cash: 0, payment_credit: 0, payment_debit: 0, payment_etransfer: 0, payment_gift_card: 0, tips, ...p, ...extra })

test('closes with no differences: envelope mode', () => {
  const slips = [
    slip('a', { payment_cash: 60 }, [{ cash_tip: 10, card_tip: 0 }]),
    slip('b', { payment_credit: 101.7 + 15 }, [{ cash_tip: 0, card_tip: 15 }]),
    slip('c', { payment_debit: 45.2 }),
    slip('v', { payment_cash: 999 }, [], { is_voided: true }),
  ]
  const r = buildDemoClose({ date: '2026-12-13', slips, tillFloat: 150, userId: 'u1', closedAt: 'x' })
  assert.equal(r.expected_cash, 60)
  assert.equal(r.actual_cash, 50)               // 60 cash in - 10 cash tips paid out
  assert.equal(r.variance_cash, 0)
  assert.equal(r.cash_counted, 50)
  assert.equal(r.expected_credit, 116.7)
  assert.equal(r.actual_credit, 116.7)          // visa + mc + amex add back to the expected credit
  assert.equal(r.clover_visa + r.clover_mc + r.clover_amex, 116.7)
  assert.equal(r.actual_debit, 45.2)
  assert.equal(r.variance_credit, 0)
  assert.equal(r.variance_debit, 0)
  assert.equal(r.clover_tips, 15)
  assert.equal(r.closed_by, 'u1')
})

test('drawer mode counts the float too but still has no variance', () => {
  const r = buildDemoClose({ date: 'd', slips: [slip('a', { payment_cash: 100 })], tillFloat: 150, mode: 'drawer' })
  assert.equal(r.cash_counted, 250)
  assert.equal(r.actual_cash, 100)
  assert.equal(r.variance_cash, 0)
  assert.equal(r.cash_mode, 'drawer')
})

test('e-transfers are all ticked', () => {
  const r = buildDemoClose({ date: 'd', slips: [slip('e1', { payment_etransfer: 40 }), slip('e2', { payment_etransfer: 20 })] })
  assert.deepEqual(r.etransfer_checked, ['e1', 'e2'])
  assert.equal(r.actual_etransfer, 60)
  assert.equal(r.variance_etransfer, 0)
})

test('an empty day gives a zero close', () => {
  const r = buildDemoClose({ date: 'd', slips: [] })
  assert.equal(r.expected_cash, 0)
  assert.equal(r.actual_cash, 0)
  assert.equal(r.clover_visa, null)
})

test('daysToClose: past days with sales and no close, optionally keeping the newest open', () => {
  const args = { slipDates: ['2026-12-10', '2026-12-13', '2026-12-14', '2026-12-15', '2026-10-01'], closedDates: ['2026-12-10'], today: '2026-12-15', from: '2026-10-16' }
  assert.deepEqual(daysToClose(args), ['2026-12-13', '2026-12-14'])
  assert.deepEqual(daysToClose({ ...args, keepLatest: true }), ['2026-12-13'])
  assert.deepEqual(daysToClose({ ...args, slipDates: [] }), [])
})
