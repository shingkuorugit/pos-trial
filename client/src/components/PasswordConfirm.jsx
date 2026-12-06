import { useState } from 'react'
import { Lock } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase.js'

/** The "enter your password again" window used by useRecentPassword (hooks/useRecentPassword.jsx). */
export default function PasswordConfirmModal({ hint, onCancel, onVerified }) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    if (!password) return
    setBusy(true); setError('')
    const { error: err } = await supabase.auth.signInWithPassword({ email: user.email, password })
    setBusy(false)
    if (err) { setError(t.ks_pwWrong); return }
    onVerified()
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 px-4" onClick={onCancel}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Lock size={18} className="text-pink-600" />
          <h3 className="font-semibold text-gray-900">{t.ks_pwTitle}</h3>
        </div>
        <p className="text-xs text-gray-500">{hint || t.ks_pwHint}</p>
        <input type="password" autoFocus autoComplete="current-password" placeholder={t.ks_pwPlaceholder} value={password}
          onChange={e => { setPassword(e.target.value); setError('') }}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
        {error && <p className="text-xs text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.ks_cancel}</button>
          <button type="submit" disabled={busy || !password} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-60">{busy ? '…' : t.ks_pwConfirm}</button>
        </div>
      </form>
    </div>
  )
}
