import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'
import { torontoToday } from '../utils/calculations.js'
import { CLOSE_LOOKBACK_DAYS, addDaysStr, closeStatus, summarizeStatus } from '../utils/closeStatus.mjs'

/**
 * Days that need attention at the daily close (last CLOSE_LOOKBACK_DAYS days):
 * { red: [dates], yellow: [dates], map: Map<date, 'red'|'yellow'> }. Refreshes every 5 minutes, when the
 * window regains focus and after a close is saved ('daily-close-changed'). Pass enabled=false for roles
 * that never see it.
 */
export function useCloseStatus(enabled = true) {
  const [state, setState] = useState({ red: [], yellow: [], map: new Map() })
  useEffect(() => {
    if (!enabled) return undefined
    let alive = true
    const load = async () => {
      try {
        const today = torontoToday()
        const from = addDaysStr(today, -CLOSE_LOOKBACK_DAYS)
        const data = await db.getCloseStatusData(from, today)
        const map = closeStatus({ ...data, today, from })
        if (alive) setState({ ...summarizeStatus(map), map })
      } catch { /* the badge is a convenience: never block the page */ }
    }
    load()
    const id = setInterval(load, 300000)
    window.addEventListener('focus', load)
    window.addEventListener('daily-close-changed', load)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('focus', load)
      window.removeEventListener('daily-close-changed', load)
    }
  }, [enabled])
  return state
}
