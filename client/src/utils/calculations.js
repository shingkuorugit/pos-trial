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
    (parseFloat(payment.cash) || 0) +
    (parseFloat(payment.credit) || 0) +
    (parseFloat(payment.debit) || 0) +
    (parseFloat(payment.gift_card) || 0)
  )
}

export function calcCommission(servicePrice, commissionPct) {
  return parseFloat((servicePrice * commissionPct).toFixed(2))
}

// Surcharge is calculated on the pre-surcharge service total.
// Returns a positive number (fee added) or negative (discount applied).
// card_surcharge: applied when any credit/debit is used.
// cash_discount:  applied when any cash is used (and no card).
export function calcSurcharge(settings, serviceTotal, creditStr, debitStr, cashStr) {
  const { surcharge_type: type, surcharge_mode: mode, surcharge_value: value } = settings ?? {}
  if (!type || type === 'none' || !value || value <= 0) return 0

  const credit = parseFloat(creditStr) || 0
  const debit  = parseFloat(debitStr)  || 0
  const cash   = parseFloat(cashStr)   || 0
  const hasCard = credit > 0 || debit > 0

  if (type === 'card_surcharge') {
    if (!hasCard) return 0
    const amt = mode === 'fixed'
      ? parseFloat(value)
      : parseFloat((serviceTotal * value / 100).toFixed(2))
    return Math.max(amt, 0)
  }

  if (type === 'cash_discount') {
    if (cash <= 0) return 0
    const amt = mode === 'fixed'
      ? parseFloat(value)
      : parseFloat((serviceTotal * value / 100).toFixed(2))
    return -Math.max(amt, 0)
  }

  return 0
}

export function fmt(amount) {
  return `$${parseFloat(amount || 0).toFixed(2)}`
}
