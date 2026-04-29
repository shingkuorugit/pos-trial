import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../lib/supabase.js'
import { db } from '../lib/db.js'

// Layout.jsx sets isLockUnlock = true before verifyOtp() on the lock screen
// so we don't double-log session unlocks as new logins.
export const authFlags = { isLockUnlock: false }

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  async function loadProfile(userId) {
    const { data } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    setProfile(data ?? null)
    setLoading(false)
    return data
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const u = session?.user ?? null
      setUser(u)
      if (u) loadProfile(u.id)
      else    setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      const u = session?.user ?? null
      setUser(u)
      if (u) {
        const prof = await loadProfile(u.id)
        if (event === 'SIGNED_IN' && !authFlags.isLockUnlock && prof) {
          db.logActivity({
            userId:    u.id,
            userName:  prof.name ?? u.email,
            userEmail: u.email,
            role:      prof.role ?? 'unknown',
            action:    'login',
          }).catch(() => {})
        }
        authFlags.isLockUnlock = false
      } else {
        setProfile(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error ?? null }
  }

  async function signOut() {
    await supabase.auth.signOut()
  }

  const role   = profile?.role    ?? 'tech'
  const techId = profile?.tech_id ?? null

  return (
    <AuthContext.Provider value={{ user, role, techId, profile, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
