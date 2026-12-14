// Payment settings (till float, tax, surcharge...) as the Checkout & payments page edits them: text boxes, saved together.
export const PAYMENT_KEYS = ['till_float', 'tax_pct', 'close_variance_flag', 'currency', 'credit_surcharge_mode', 'credit_surcharge_value', 'cash_discount_pct', 'commission_basis']
export function paymentDraft(s) {
  return {
    till_float: String(s.till_float ?? 150),
    tax_pct: s.tax_rate != null ? String(parseFloat((s.tax_rate * 100).toFixed(4))) : '',
    close_variance_flag: String(s.close_variance_flag ?? 10),
    currency: s.currency || 'CAD',
    credit_surcharge_mode: s.credit_surcharge_mode ?? 'percent',
    credit_surcharge_value: String(s.credit_surcharge_value ?? ''),
    cash_discount_pct: String(s.cash_discount_pct ?? ''),
    commission_basis: s.commission_basis === 'after' ? 'after' : 'before',
  }
}
/** The values to write for the keys that changed (numbers as numbers; blank number = 0). */
export function paymentPatch(draft, base) {
  const num = v => parseFloat(v) || 0
  const out = {}
  for (const k of PAYMENT_KEYS) {
    if (draft[k] === base[k]) continue
    if (k === 'tax_pct') { if (draft.tax_pct !== '') out.tax_rate = num(draft.tax_pct) / 100 }
    else if (k === 'currency' || k === 'credit_surcharge_mode' || k === 'commission_basis') out[k] = draft[k]
    else out[k] = num(draft[k])
  }
  return out
}

