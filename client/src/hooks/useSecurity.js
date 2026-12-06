import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { parseIdleMinutes, contactHidden } from '../utils/security.mjs'

// Optional security switches (Admin → Security). All off by default.
export const SECURITY_EVENT = 'security-changed'
export function notifySecurityChanged() { window.dispatchEvent(new Event(SECURITY_EVENT)) }

/** { idleMin, hideContactSetting } — null until loaded. */
export function useSecuritySettings() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    const refresh = () => db.getSettings().then(v => { if (alive) setS(v ?? {}) }).catch(() => {})
    refresh()
    window.addEventListener(SECURITY_EVENT, refresh)
    return () => { alive = false; window.removeEventListener(SECURITY_EVENT, refresh) }
  }, [])
  return s
}

/** True when this signed-in person should see masked client phone/email. */
export function useContactHidden() {
  const { role } = useAuth()
  const s = useSecuritySettings()
  return contactHidden(s, role)
}

export function idleMinutesOf(settings) { return parseIdleMinutes(settings?.idle_logout_min) }
