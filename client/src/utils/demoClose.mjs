// TRIAL REPO ONLY (used by components/TrialDemoFill.jsx). Pure: builds the daily_closes row a closer would
// save for a past day when every count matches the POS exactly (no differences, no note needed).
// It follows pages/DailyClose.jsx handleSubmit field by field, using the same cashPlan() maths.
import { cashPlan, cleanCashMode } from './dailyCloseCalc.mjs'

const r2 = n => Math.round((Number(n) || 0) * 100) / 100
const sum = (list, f) => r2((list ?? []).reduce((t, x) => t + (Number(f(x)) || 0), 0))

/** Days that need closing: have a non-voided slip, no close yet, strictly before today, inside the lookback.
 *  keepLatest = leave the newest such day open (so a demo can close it live). */
export function daysToClose({ slipDates, closedDates, today, from, keepLatest = false }) {
  const closed = new Set(closedDates ?? [])
  const days = [...new Set(slipDates ?? [])].filter(d => d < today && d >= from && !closed.has(d)).sort()
  return keepLatest ? days.slice(0, -1) : days
}

/** The row to save. slips = that day's slips as db.getSlipsByDate returns them (voided ones are ignored). */
export function buildDemoClose({ date, slips, tillFloat = 150, mode = 'envelope', userId = null, closedAt = null }) {
  const live = (slips ?? []).filter(s => !s.is_voided)
  const expected = {
    cash: sum(live, s => s.payment_cash),
    credit: sum(live, s => s.payment_credit),
    debit: sum(live, s => s.payment_debit),
    etransfer: sum(live, s => s.payment_etransfer),
    gift_card: sum(live, s => s.payment_gift_card),
  }
  const cashTips = sum(live, s => sum(s.tips, t => t.cash_tip))
  const cardTips = sum(live, s => sum(s.tips, t => t.card_tip))
  const cashMode = cleanCashMode(mode)
  const should = cashPlan({ cashIn: expected.cash, tipsPaid: cashTips, expenses: 0, float: tillFloat, mode: cashMode, counted: '' })
  const counted = should.shouldCount                       // the closer counted exactly what the POS expects
  const cash = cashPlan({ cashIn: expected.cash, tipsPaid: cashTips, expenses: 0, float: tillFloat, mode: cashMode, counted })

  // Card machine report: debit = INTERAC, credit = VISA + MC + AMEX (split 60 / 30 / 10 so it reads like a real report)
  const visa = r2(expected.credit * 0.6)
  const mc = r2(expected.credit * 0.3)
  const amex = r2(expected.credit - visa - mc)
  const etSlips = live.filter(s => (Number(s.payment_etransfer) || 0) > 0)
  const etChecked = etSlips.map(s => s.id)

  return {
    date,
    expected_cash: expected.cash, expected_credit: expected.credit, expected_debit: expected.debit,
    expected_etransfer: expected.etransfer, expected_gift_card: expected.gift_card,
    actual_cash: cash.envelope, actual_credit: r2(visa + mc + amex), actual_debit: expected.debit,
    actual_etransfer: sum(etSlips, s => s.payment_etransfer), actual_gift_card: expected.gift_card,
    variance_cash: cash.variance, variance_credit: 0, variance_debit: 0, variance_etransfer: 0, variance_gift_card: 0,
    closed_by: userId, closed_at: closedAt,
    notes: null,
    cash_expenses: 0, cash_expenses_notes: null, cash_expense_lines: [],
    cash_counted: counted, cash_mode: cashMode, etransfer_checked: etChecked,
    clover_tips: cardTips || null,
    clover_visa: visa || null, clover_mc: mc || null, clover_amex: amex || null,
    clover_interac: expected.debit || null,
  }
}
