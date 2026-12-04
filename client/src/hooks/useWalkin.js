import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'

// The walk-in (big-button) checkout only exists when the owner switches it on
// (app_settings.walkin_enabled = 'true', Admin → Settings → Salon & payments).
// Off (or missing) = the app is exactly the booking core: no Checkout menu,
// /checkout and /admin/checkout go home, Calendar → Checkout opens the slip form.

export const WALKIN_EVENT = 'walkin-changed'

export function isWalkinOn(settings) {
  return String(settings?.walkin_enabled ?? '').toLowerCase() === 'true'
}

/** Tell open pages (menu, calendar…) the switch changed. */
export function notifyWalkinChanged() {
  window.dispatchEvent(new Event(WALKIN_EVENT))
}

/** true / false once loaded, null while loading. */
export function useWalkinOn() {
  const [on, setOn] = useState(null)
  useEffect(() => {
    let alive = true
    const refresh = () => db.getSettings().then(s => { if (alive) setOn(isWalkinOn(s)) }).catch(() => { if (alive) setOn(false) })
    refresh()
    window.addEventListener(WALKIN_EVENT, refresh)
    return () => { alive = false; window.removeEventListener(WALKIN_EVENT, refresh) }
  }, [])
  return on
}
