import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase.js'
import { reportLogin } from '../lib/loginEvent.js'
import { emailCase } from '../utils/textCase.mjs'

export default function Login() {
  const { user, loading } = useAuth()
  const { t } = useLanguage()
  const navigate = useNavigate()

  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [error,    setError]    = useState('')
  const [busy,     setBusy]     = useState(false)
  // Shown once after the owner's inactivity sign-out (Admin → Security)
  const [idleNote] = useState(() => { try { const v = localStorage.getItem('idle_signed_out'); if (v) localStorage.removeItem('idle_signed_out'); return !!v } catch { return false } })

  useEffect(() => {
    if (!loading && user) navigate('/slips', { replace: true })
  }, [user, loading, navigate])

  async function handleCredentials(e) {
    e.preventDefault()
    setError('')
    setBusy(true)

    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password })
    if (signInErr) {
      // Wrong email/password → friendly message; anything else (bad API key,
      // network, Supabase paused) → show the real reason so it can be fixed
      const wrongCreds = signInErr.status === 400 || /invalid login credentials/i.test(signInErr.message ?? '')
      setError(wrongCreds ? t.login_invalidCreds : `Can't sign in: ${signInErr.message || 'unknown error'}`)
      setBusy(false)
      return
    }

    reportLogin() // optional sign-in history (Admin → Security); never blocks the login
    navigate('/slips', { replace: true })
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">{t.login_title}</h1>

          <p className="text-sm text-gray-500 mb-6">{t.login_signIn}</p>
          <form onSubmit={handleCredentials} className="flex flex-col gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.login_email}</label>
              <input
                type="email"
                required
                autoComplete="email"
                autoFocus
                value={email}
                onChange={e => setEmail(emailCase(e.target.value))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.login_password}</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            {idleNote && !error && <p className="text-sm text-amber-700">{t.login_idleOut}</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 transition-colors disabled:opacity-60"
            >
              {busy ? t.login_verifying : t.login_continue}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
