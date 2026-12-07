import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../lib/supabase.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  async function loadProfile(userId) {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle()
      if (error) console.error('Failed to load profile:', error)
      // A deactivated login (054) is signed straight out
      if (data && data.is_active === false) { setProfile(null); setUser(null); await supabase.auth.signOut(); return }
      setProfile(data ?? null)
    } catch (err) {
      console.error('Failed to load profile:', err)
      setProfile(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    // Get the current session on mount
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (cancelled) return
        const u = session?.user ?? null
        setUser(u)
        if (u) loadProfile(u.id)
        else    setLoading(false)
      })
      .catch(err => {
        console.error('Failed to get session:', err)
        if (!cancelled) setLoading(false)
      })

    // Keep in sync with auth state changes.
    // IMPORTANT: never await Supabase calls directly inside this callback —
    // supabase-js holds its auth lock while the callback runs, so a query here
    // deadlocks (sign-in / token refresh hang forever). Defer with setTimeout.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null
      setUser(u)
      if (u) setTimeout(() => { if (!cancelled) loadProfile(u.id) }, 0)
      else { setProfile(null); setLoading(false) }
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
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
