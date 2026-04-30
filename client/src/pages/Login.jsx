import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase.js'

async function getUserRole(userId) {
  const { data } = await supabase.from('user_profiles').select('role').eq('id', userId).maybeSingle()
  return data?.role ?? 'tech'
}

export default function Login() {
  const { user, loading } = useAuth()
  const { t } = useLanguage()
  const navigate = useNavigate()

  const [step,     setStep]     = useState('credentials') // 'credentials' | 'otp'
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [otpCode,  setOtpCode]  = useState('')
  const [error,    setError]    = useState('')
  const [busy,     setBusy]     = useState(false)

  // Prevents auto-navigation to /slips while OTP step is in progress
  const pendingOtp = useRef(false)

  useEffect(() => {
    if (!loading && user && !pendingOtp.current) navigate('/slips', { replace: true })
  }, [user, loading, navigate])

  async function handleCredentials(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    pendingOtp.current = true

    // Verify password is correct
    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({ email, password })
    if (signInErr) {
      pendingOtp.current = false
      setError(t.login_invalidCreds)
      setBusy(false)
      return
    }

    // Owners skip OTP and log straight in
    const role = await getUserRole(signInData.user.id)
    if (role === 'owner') {
      pendingOtp.current = false
      setBusy(false)
      navigate('/slips', { replace: true })
      return
    }

    // Sign out immediately — real session created after OTP
    await supabase.auth.signOut()

    // Send code to the company email
    const { error: otpErr } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    })
    if (otpErr) {
      pendingOtp.current = false
      setError(otpErr.message)
      setBusy(false)
      return
    }

    setStep('otp')
    setBusy(false)
  }

  async function handleOtp(e) {
    e.preventDefault()
    setError('')
    setBusy(true)

    const { error: verifyErr } = await supabase.auth.verifyOtp({
      email,
      token: otpCode,
      type:  'email',
    })

    if (verifyErr) {
      setError(t.login_invalidCode)
      setOtpCode('')
      setBusy(false)
      return
    }

    // On success: onAuthStateChange fires → user set → useEffect navigates
    pendingOtp.current = false
  }

  function handleOtpChange(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 8)
    setOtpCode(val)
    setError('')
    if (val.length === 8) {
      setTimeout(() => document.getElementById('otp-login-btn')?.click(), 0)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">{t.login_title}</h1>

          {step === 'credentials' ? (
            <>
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
                    onChange={e => setEmail(e.target.value)}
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
                {error && <p className="text-sm text-red-600">{error}</p>}
                <button
                  type="submit"
                  disabled={busy}
                  className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 transition-colors disabled:opacity-60"
                >
                  {busy ? t.login_verifying : t.login_continue}
                </button>
              </form>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-500 mb-1">{t.login_checkEmail}</p>
              <p className="text-xs text-gray-400 mb-6">{email}</p>
              <form onSubmit={handleOtp} className="flex flex-col gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t.login_verifyCode}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    autoFocus
                    value={otpCode}
                    onChange={handleOtpChange}
                    placeholder="00000000"
                    className="w-full border border-gray-300 rounded-lg px-3 py-3 text-center text-2xl font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>
                {error && <p className="text-sm text-red-600">{error}</p>}
                <button
                  id="otp-login-btn"
                  type="submit"
                  disabled={otpCode.length !== 8 || busy}
                  className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 transition-colors disabled:opacity-60"
                >
                  {busy ? t.login_verifying : t.login_signInBtn}
                </button>
                <button
                  type="button"
                  onClick={() => { setStep('credentials'); setOtpCode(''); setError('') }}
                  className="text-xs text-gray-400 hover:text-gray-600"
                >
                  {t.login_back}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
