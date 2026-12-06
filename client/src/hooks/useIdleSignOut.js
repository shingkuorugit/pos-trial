import { useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { useSecuritySettings, idleMinutesOf } from './useSecurity.js'
import { IDLE_ROLES } from '../utils/security.mjs'

const KEY = 'last_activity'
export const IDLE_NOTICE_KEY = 'idle_signed_out'

/** Signs owner/manager out after the owner's chosen minutes without activity (any tab counts). Off unless switched on. */
export function useIdleSignOut() {
  const { user, role, signOut } = useAuth()
  const settings = useSecuritySettings()
  const idleMin = idleMinutesOf(settings)
  useEffect(() => {
    if (!user || !idleMin || !IDLE_ROLES.includes(role)) return
    let lastWrite = 0
    const touch = () => {
      const now = Date.now()
      if (now - lastWrite < 5000) return
      lastWrite = now
      try { localStorage.setItem(KEY, String(now)) } catch { /* private mode */ }
    }
    touch()
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']
    events.forEach(e => window.addEventListener(e, touch, { passive: true }))
    const timer = setInterval(() => {
      const last = Number(localStorage.getItem(KEY)) || Date.now()
      if (Date.now() - last > idleMin * 60000) {
        try { localStorage.setItem(IDLE_NOTICE_KEY, '1') } catch { /* ignore */ }
        signOut()
      }
    }, 15000)
    return () => { clearInterval(timer); events.forEach(e => window.removeEventListener(e, touch)) }
  }, [user, role, idleMin, signOut])
}
