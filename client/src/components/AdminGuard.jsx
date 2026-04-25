import { useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { useAuth } from '../context/AuthContext'
import { Lock } from 'lucide-react'

const SESSION_KEY = 'admin_verified_until'
const SESSION_MS  = 10 * 60 * 1000 // 10 minutes

function isVerified() {
  const until = sessionStorage.getItem(SESSION_KEY)
  return until && Date.now() < parseInt(until)
}

export default function AdminGuard({ children }) {
  const { user } = useAuth()
  const [verified, setVerified] = useState(() => isVerified())
  const [password, setPassword] = useState('')
  const [error,    setError]    = useState('')
  const [loading,  setLoading]  = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: user.email, password })
    setLoading(false)
    if (error) { setError('Incorrect password. Try again.'); return }
    sessionStorage.setItem(SESSION_KEY, String(Date.now() + SESSION_MS))
    setVerified(true)
  }

  if (verified) return children

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm w-full max-w-sm p-8">
        <div className="flex flex-col items-center mb-6">
          <div className="w-12 h-12 rounded-full bg-pink-100 flex items-center justify-center mb-3">
            <Lock size={22} className="text-pink-600" />
          </div>
          <h2 className="text-lg font-bold text-gray-900">Admin Access</h2>
          <p className="text-sm text-gray-500 text-center mt-1">Enter your password to continue</p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <input
            type="password"
            autoFocus
            placeholder="Password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading || !password}
            className="w-full bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-50"
          >
            {loading ? 'Verifying…' : 'Confirm'}
          </button>
        </form>
      </div>
    </div>
  )
}
