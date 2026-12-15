// Daily close maths (pure). Money in the POS is whole cents, so everything is rounded to 2 decimals.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100
const num = v => (v === '' || v == null ? 0 : Number(v) || 0)

export const CASH_MODES = ['envelope', 'drawer']
export const cleanCashMode = v => (v === 'drawer' ? 'drawer' : 'envelope')

/** Paid-out receipts: keep rows with an amount, tidy the text. */
export function cleanExpenseLines(lines) {
  return (lines ?? []).map(l => ({ note: String(l?.note ?? '').trim(), amount: r2(num(l?.amount)) })).filter(l => l.amount > 0)
}
export const expenseTotal = lines => r2(cleanExpenseLines(lines).reduce((s, l) => s + l.amount, 0))

/**
 * The cash side of closing.
 *  cashIn        cash payments of the day (cash tips are part of it)
 *  tipsPaid      cash tips paid out to the techs
 *  expenses      total paid out of the drawer (receipts go in the envelope)
 *  float         the till float that stays for tomorrow
 *  mode          'envelope': the closer counts what is taken OUT (float goes back); 'drawer': counts the whole drawer
 *  counted       what was typed ('' = not counted yet)
 * Both modes give the same variance; they only differ in what the closer counts.
 */
export function cashPlan({ cashIn, tipsPaid = 0, expenses = 0, float = 0, mode = 'envelope', counted = '' }) {
  const shouldEnvelope = r2(cashIn - tipsPaid - expenses)
  const fl = r2(float)
  const shouldCount = mode === 'drawer' ? r2(shouldEnvelope + fl) : shouldEnvelope
  const entered = !(counted === '' || counted == null)
  const typed = r2(num(counted))
  const envelope = mode === 'drawer' ? r2(typed - fl) : typed
  return {
    shouldEnvelope, shouldCount, entered,
    envelope: entered ? envelope : 0,
    variance: entered ? r2(envelope - shouldEnvelope) : 0,
    leaveInTill: fl,
    deposit: entered ? Math.max(0, envelope) : Math.max(0, shouldEnvelope),
  }
}

/**
 * The card machine report: debit (Interac) and credit (Visa + MC + Amex) typed from the printed end-of-day report
 * against what the POS recorded. crossHint = an amount that is missing from one and extra in the other
 * (a Visa Debit card rung as Debit in the POS, say) so the closer can find the slip.
 */
export function cardCheck({ expected, typed }) {
  const credit = r2(num(typed.visa) + num(typed.mc) + num(typed.amex))
  const debit = r2(num(typed.interac))
  const creditEntered = ['visa', 'mc', 'amex'].some(k => typed[k] !== '' && typed[k] != null)
  const debitEntered = typed.interac !== '' && typed.interac != null
  const creditDiff = r2(credit - num(expected.credit))
  const debitDiff = r2(debit - num(expected.debit))
  const cross = creditDiff !== 0 && r2(creditDiff + debitDiff) === 0 ? Math.abs(creditDiff) : 0
  return {
    credit, debit, creditEntered, debitEntered, creditDiff, debitDiff,
    creditOk: creditDiff === 0, debitOk: debitDiff === 0,
    total: r2(credit + debit), expectedTotal: r2(num(expected.credit) + num(expected.debit)),
    crossHint: cross, // the amount that moved between debit and credit (0 = none)
  }
}

/** E-transfers ticked as seen in the bank. */
export const etransferTotal = (slips, checked) => {
  const set = new Set(checked ?? [])
  return r2((slips ?? []).filter(s => set.has(s.id)).reduce((t, s) => t + num(s.payment_etransfer), 0))
}

/** Denominations for "Count by bills & coins" (CAD). */
export const DENOMS = [100, 50, 20, 10, 5, 2, 1, 0.25, 0.1, 0.05]
export const countTotal = counts => r2(DENOMS.reduce((s, d) => s + d * Math.max(0, Math.floor(num(counts?.[d]))), 0))

/**
 * What still needs doing before the day can be closed: translation keys (dc_need_*). Empty = ready.
 * A difference anywhere needs a note, so the owner can see why.
 */
export function closeBlockers({ cash, card, expected, etransferDiff, note }) {
  const need = []
  if (!cash.entered && (cash.shouldEnvelope > 0 || expected.cash > 0)) need.push('dc_need_cash')
  if (num(expected.debit) > 0 && !card.debitEntered) need.push('dc_need_debit')
  if (num(expected.credit) > 0 && !card.creditEntered) need.push('dc_need_credit')
  const anyDiff = cash.variance !== 0 || (card.debitEntered && card.debitDiff !== 0) || (card.creditEntered && card.creditDiff !== 0) || etransferDiff !== 0
  if (anyDiff && !String(note ?? '').trim()) need.push('dc_need_note')
  return need
}
