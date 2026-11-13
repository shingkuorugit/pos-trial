import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'

// The loyalty program only runs when the owner switches it on
// (app_settings.loyalty_enabled = 'true'). Off = no earning, no redeeming,
// no Loyalty tab. Credits already earned are kept until reset.

export const LOYALTY_EVENT = 'loyalty-changed'

export function isLoyaltyOn(settings) {
  return String(settings?.loyalty_enabled ?? '').toLowerCase() === 'true'
}

/** Tell open pages (nav, slip form, header) the switch or Admin settings changed. */
export function notifyLoyaltyChanged() {
  window.dispatchEvent(new Event(LOYALTY_EVENT))
}

/** true / false once loaded, null while loading. */
export function useLoyaltyOn() {
  const [on, setOn] = useState(null)
  useEffect(() => {
    let alive = true
    const refresh = () => db.getSettings().then(s => { if (alive) setOn(isLoyaltyOn(s)) }).catch(() => {})
    refresh()
    window.addEventListener(LOYALTY_EVENT, refresh)
    return () => { alive = false; window.removeEventListener(LOYALTY_EVENT, refresh) }
  }, [])
  return on
}
