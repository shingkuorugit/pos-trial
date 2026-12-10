import { displayPhone } from './phone.mjs'

export function calcSubtotal(lineItems) {
  return lineItems.reduce((sum, item) => sum + (parseFloat(item.price) || 0), 0)
}

export function calcDiscount(discountAmount) {
  return parseFloat(discountAmount) || 0
}

export function calcTax(subtotal, discount, taxRate) {
  const taxable = Math.max(subtotal - discount, 0)
  return parseFloat((taxable * taxRate).toFixed(2))
}

export function calcTotal(subtotal, discount, taxAmount) {
  return parseFloat((Math.max(subtotal - discount, 0) + taxAmount).toFixed(2))
}

export function calcTipsTotal(tips) {
  return Object.values(tips).reduce((sum, t) => {
    return sum + (parseFloat(t.cash) || 0) + (parseFloat(t.card) || 0)
  }, 0)
}

export function calcGrandTotal(total, tipsTotal) {
  return parseFloat((total + tipsTotal).toFixed(2))
}

export function calcPaymentTotal(payment) {
  return (
    (parseFloat(payment.cash)       || 0) +
    (parseFloat(payment.credit)     || 0) +
    (parseFloat(payment.debit)      || 0) +
    (parseFloat(payment.gift_card)  || 0) +
    (parseFloat(payment.etransfer)  || 0)
  )
}

export function calcCommission(servicePrice, commissionPct) {
  return parseFloat((servicePrice * commissionPct).toFixed(2))
}

// Credit card surcharge — only applied when credit card is used (not debit).
// Percentage is calculated on the credit amount only, capped at the pre-surcharge
// total to prevent circular inflation when the full amount is paid by credit.
export function calcCreditSurcharge(settings, preChargeTotal, creditStr) {
  const value  = parseFloat(settings?.credit_surcharge_value) || 0
  const mode   = settings?.credit_surcharge_mode ?? 'percent'
  const credit = parseFloat(creditStr) || 0
  if (value <= 0 || credit <= 0) return 0
  const base = Math.min(credit, preChargeTotal)
  return mode === 'fixed'
    ? parseFloat(value.toFixed(2))
    : parseFloat((base * value / 100).toFixed(2))
}

// Cash discount — only applied when 100% of payment is cash.
export function calcCashDiscount(settings, serviceTotal, payment) {
  const pct = parseFloat(settings?.cash_discount_pct) || 0
  if (pct <= 0) return 0
  const credit    = parseFloat(payment?.credit)    || 0
  const debit     = parseFloat(payment?.debit)     || 0
  const gift_card = parseFloat(payment?.gift_card) || 0
  const cash      = parseFloat(payment?.cash)      || 0
  if (credit > 0 || debit > 0 || gift_card > 0 || cash <= 0) return 0
  return parseFloat((serviceTotal * pct / 100).toFixed(2))
}

// Format a phone number as "# ###-###-####".
// Strips non-digits, caps at 11. Auto-prepend happens on blur (see PhoneInput).
// Numbers with another country code ("+44 7911123456") are shown as stored.
export function formatPhone(raw) {
  if (String(raw ?? '').trim().startsWith('+')) return displayPhone(raw)
  const digits = raw.replace(/\D/g, '').slice(0, 11)
  if (!digits) return ''
  let out = digits[0]
  if (digits.length > 1) out += ' ' + digits.slice(1, Math.min(digits.length, 4))
  if (digits.length > 4) out += '-' + digits.slice(4, Math.min(digits.length, 7))
  if (digits.length > 7) out += '-' + digits.slice(7)
  return out
}

// Normalize to last 10 digits for format-agnostic comparison.
export function phoneDigits(phone) {
  return (phone || '').replace(/\D/g, '').slice(-10)
}

export function fmt(amount) {
  return `$${parseFloat(amount || 0).toFixed(2)}`
}

// Always returns today's date as YYYY-MM-DD in Toronto (Eastern) time.
// Uses Intl so it stays correct regardless of the device's system timezone.
export function torontoToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
}
