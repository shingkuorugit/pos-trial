// Transactions list: payment kinds, search, sort (pure).
export const PAY_KINDS = [
  { key: 'cash', field: 'payment_cash', en: 'Cash', vi: 'Tiền mặt', badge: 'bg-green-100 text-green-700', card: 'bg-green-50 border-green-200' },
  { key: 'credit', field: 'payment_credit', en: 'Credit', vi: 'Credit', badge: 'bg-blue-100 text-blue-700', card: 'bg-blue-50 border-blue-200' },
  { key: 'debit', field: 'payment_debit', en: 'Debit', vi: 'Debit', badge: 'bg-indigo-100 text-indigo-700', card: 'bg-indigo-50 border-indigo-200' },
  { key: 'etransfer', field: 'payment_etransfer', en: 'E-transfer', vi: 'E-transfer', badge: 'bg-amber-100 text-amber-800', card: 'bg-amber-50 border-amber-200' },
  { key: 'gift_card', field: 'payment_gift_card', en: 'Gift card', vi: 'Thẻ quà tặng', badge: 'bg-purple-100 text-purple-700', card: 'bg-purple-50 border-purple-200' },
]
export const kindsOf = slip => PAY_KINDS.filter(k => (slip[k.field] || 0) > 0)
export const tipsOf = slip => (slip.tips || []).reduce((s, t) => s + (t.cash_tip || 0) + (t.card_tip || 0), 0)

/** Search words must all match client, tech, service, payment name or an amount (total / any payment). kind = payment key or ''. */
export function filterSlips(slips, { q = '', kind = '', onlyTips = false, onlyDiscount = false } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return slips.filter(s => {
    if (kind && !(s[PAY_KINDS.find(k => k.key === kind)?.field] > 0)) return false
    if (onlyTips && tipsOf(s) <= 0) return false
    if (onlyDiscount && !((s.discount_amount || 0) > 0)) return false
    if (!words.length) return true
    const hay = [
      s.clientName, s.collected_by_name,
      ...(s.line_items || []).flatMap(li => [li.techName, li.serviceName]),
      ...kindsOf(s).flatMap(k => [k.en, k.vi, k.key]),
      ...[s.total, ...PAY_KINDS.map(k => s[k.field])].filter(n => n > 0).map(n => Number(n).toFixed(2)),
    ].filter(Boolean).join(' ').toLowerCase()
    return words.every(w => hay.includes(w.replace(/^\$/, '')))
  })
}

export function sortSlips(slips, how = 'newest') {
  const l = [...slips]
  if (how === 'oldest') return l.sort((a, b) => a.created_at.localeCompare(b.created_at))
  if (how === 'high') return l.sort((a, b) => (b.total || 0) - (a.total || 0))
  if (how === 'low') return l.sort((a, b) => (a.total || 0) - (b.total || 0))
  return l.sort((a, b) => b.created_at.localeCompare(a.created_at))
}
