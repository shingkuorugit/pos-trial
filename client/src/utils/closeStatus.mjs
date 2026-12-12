// Which days need attention at the daily close (nav badge, Today, Daily close calendar). Pure, tested.
//   red    = a PAST day with sales and no daily close
//   yellow = a day that WAS closed but the cash / card count differs from what the slips expected
// Today is never red (the day isn't over); a day with no sales never is (the salon was closed).

export const CLOSE_LOOKBACK_DAYS = 60 // older days are ignored: imported / pre-app history would all look "missed"
export const VARIANCE_KEYS = ['variance_cash', 'variance_credit', 'variance_debit', 'variance_etransfer', 'variance_gift_card']

/** 'YYYY-MM-DD' plus n days (calendar arithmetic, no time zones involved). */
export function addDaysStr(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}

export function hasVariance(close) {
  return VARIANCE_KEYS.some(k => Math.abs(Number(close?.[k]) || 0) >= 0.005)
}

/**
 * @param slipDates dates (YYYY-MM-DD) that have at least one non-voided slip
 * @param closes    daily close rows ({ date, closed_at?, variance_* })
 * @returns Map<date, 'red' | 'yellow'>
 */
export function closeStatus({ slipDates, closes, today, from }) {
  const out = new Map()
  const latest = new Map()
  for (const c of [...closes].sort((a, b) => String(a.closed_at ?? '').localeCompare(String(b.closed_at ?? '')))) latest.set(c.date, c)
  for (const date of new Set(slipDates)) {
    if (date < from || date >= today) continue
    if (!latest.has(date)) out.set(date, 'red')
  }
  for (const [date, c] of latest) {
    if (date < from || date > today) continue
    if (hasVariance(c)) out.set(date, 'yellow')
  }
  return out
}

/** { red: [...], yellow: [...] }, newest first. */
export function summarizeStatus(map) {
  const pick = kind => [...map].filter(([, k]) => k === kind).map(([d]) => d).sort().reverse()
  return { red: pick('red'), yellow: pick('yellow') }
}
