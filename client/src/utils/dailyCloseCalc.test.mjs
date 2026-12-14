import test from 'node:test'
import assert from 'node:assert/strict'
import { cashPlan, cardCheck, cleanExpenseLines, expenseTotal, etransferTotal, countTotal, closeBlockers, cleanCashMode } from './dailyCloseCalc.mjs'

test('cashPlan: both modes give the same variance', () => {
  const base = { cashIn: 180, tipsPaid: 0, expenses: 20.5, float: 100 }
  const env = cashPlan({ ...base, mode: 'envelope', counted: '154.5' })
  const drw = cashPlan({ ...base, mode: 'drawer', counted: '254.5' })
  assert.equal(env.shouldEnvelope, 159.5)
  assert.equal(env.variance, -5); assert.equal(drw.variance, -5)
  assert.equal(drw.shouldCount, 259.5)
  assert.equal(env.deposit, 154.5); assert.equal(drw.deposit, 154.5)
  assert.equal(drw.leaveInTill, 100)
})
test('cashPlan: not counted yet = no variance, deposit shows what it should be', () => {
  const p = cashPlan({ cashIn: 100, tipsPaid: 10, expenses: 0, float: 50, counted: '' })
  assert.equal(p.entered, false); assert.equal(p.variance, 0); assert.equal(p.deposit, 90)
})
test('expense lines: rows without an amount are dropped', () => {
  const lines = [{ note: ' Nail files ', amount: '12' }, { note: 'x', amount: '' }, { note: 'Cotton', amount: 8.5 }]
  assert.deepEqual(cleanExpenseLines(lines), [{ note: 'Nail files', amount: 12 }, { note: 'Cotton', amount: 8.5 }])
  assert.equal(expenseTotal(lines), 20.5)
})
test('cardCheck: Visa + MC + Amex against credit, Interac against debit; a Visa Debit rung as Debit shows as a cross hint', () => {
  const c = cardCheck({ expected: { credit: 100, debit: 50 }, typed: { visa: '60', mc: '40', amex: '', interac: '50' } })
  assert.equal(c.creditOk, true); assert.equal(c.debitOk, true); assert.equal(c.total, 150)
  const x = cardCheck({ expected: { credit: 100, debit: 50 }, typed: { visa: '122.6', mc: '', amex: '', interac: '27.4' } })
  assert.equal(x.creditDiff, 22.6); assert.equal(x.debitDiff, -22.6); assert.equal(x.crossHint, 22.6)
  const none = cardCheck({ expected: { credit: 100, debit: 50 }, typed: { visa: '', mc: '', amex: '', interac: '' } })
  assert.equal(none.creditEntered, false); assert.equal(none.debitEntered, false)
})
test('etransferTotal: only the ticked ones', () => {
  const slips = [{ id: 'a', payment_etransfer: 33.9 }, { id: 'b', payment_etransfer: 22.6 }]
  assert.equal(etransferTotal(slips, ['a']), 33.9)
  assert.equal(etransferTotal(slips, []), 0)
})
test('countTotal: bills and coins', () => {
  assert.equal(countTotal({ 20: 3, 5: 1, 1: 2, 0.25: 4 }), 68)
  assert.equal(countTotal({}), 0)
})
test('closeBlockers: counted cash, card totals, and a note when anything differs', () => {
  const cash = cashPlan({ cashIn: 100, counted: '' })
  const card = cardCheck({ expected: { credit: 10, debit: 5 }, typed: { visa: '', mc: '', amex: '', interac: '' } })
  assert.deepEqual(closeBlockers({ cash, card, expected: { cash: 100, credit: 10, debit: 5 }, etransferDiff: 0, note: '' }), ['dc_need_cash', 'dc_need_debit', 'dc_need_credit'])
  const cash2 = cashPlan({ cashIn: 100, counted: '95' })
  const card2 = cardCheck({ expected: { credit: 10, debit: 5 }, typed: { visa: '10', mc: '', amex: '', interac: '5' } })
  assert.deepEqual(closeBlockers({ cash: cash2, card: card2, expected: { cash: 100, credit: 10, debit: 5 }, etransferDiff: 0, note: '' }), ['dc_need_note'])
  assert.deepEqual(closeBlockers({ cash: cash2, card: card2, expected: { cash: 100, credit: 10, debit: 5 }, etransferDiff: 0, note: 'short $5' }), [])
})
test('cleanCashMode', () => { assert.equal(cleanCashMode('drawer'), 'drawer'); assert.equal(cleanCashMode('x'), 'envelope') })
