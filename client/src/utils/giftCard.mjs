// Gift cards (migration 074): pure helpers shared by the checkout sale step and the Gift cards tab.

/** 416-555-0100 style while typing (digits only in, nothing invented). */
export function formatPhoneDigits(d) {
  const s = String(d ?? '').replace(/\D/g, '').slice(0, 10)
  if (s.length > 6) return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`
  if (s.length > 3) return `${s.slice(0, 3)}-${s.slice(3)}`
  return s
}

/** Why a gift card sale can't go on yet (a translation key) or null. The buyer's name and a full phone number are both required. */
export function giftSaleError({ amount, buyerName, buyerPhone }) {
  if (!(Number(amount) > 0) || Number(amount) > 10000) return 'gs_errAmount'
  if (String(buyerName ?? '').trim().length < 2) return 'gs_errName'
  if (String(buyerPhone ?? '').replace(/\D/g, '').length < 10) return 'gs_errPhone'
  return null
}

/** The new numbers are 7-8 digits (last digit a check digit); anything else is a card from the old system. */
export const isLegacyCard = code => !/^\d{7,8}$/.test(String(code ?? ''))

export const GIFT_STATUSES = ['sold', 'partial', 'redeemed', 'refunded', 'void']

/** Cards matching a status ('' = all) and a search (number, buyer name or phone digits). */
export function filterGiftCards(cards, { status = '', q = '' } = {}) {
  const text = String(q).trim().toLowerCase()
  const digits = text.replace(/\D/g, '')
  return (cards ?? []).filter(c => {
    if (status && c.status !== status) return false
    if (!text) return true
    return String(c.code).toLowerCase().includes(text)
      || String(c.buyer_name ?? '').toLowerCase().includes(text)
      || (digits.length >= 3 && String(c.buyer_phone ?? '').replace(/\D/g, '').includes(digits))
  })
}

const r2 = n => Math.round((Number(n) || 0) * 100) / 100

/** Numbers for the top of the tab: live cards (not voided), money sold on them, and what is still owed (unspent balances). */
export function giftTotals(cards) {
  const live = (cards ?? []).filter(c => c.status !== 'void')
  const sold = r2(live.reduce((s, c) => s + Number(c.original_amount || 0), 0))
  const owed = r2(live.filter(c => c.status === 'sold' || c.status === 'partial').reduce((s, c) => s + Number(c.remaining_balance || 0), 0))
  return { count: live.length, sold, owed }
}
