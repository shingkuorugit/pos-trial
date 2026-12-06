import { useEffect, useState } from 'react'
import { reportLogin } from '../lib/loginEvent.js'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { staffInviteApi } from '../lib/staffInviteApi.js'
import { ROLES } from '../utils/roles.js'

const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'

/**
 * /join?t=<token> — the page an emailed staff invite opens (api/_lib/staffInvite.mjs).
 * The person chooses their own password; the login is created when they submit,
 * then they're signed in. `reset` = /reset?t=<token>, the owner-sent password reset
 * link (same page, existing login). English only on purpose: it's a one-time page.
 */
export default function StaffJoin({ reset = false }) {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    staffInviteApi(reset ? 'reset-info' : 'info', { token }).then(setInfo).catch(err => setError(err.message))
  }, [token, reset])

  async function submit(e) {
    e.preventDefault()
    setError('')
    const min = info?.minLength ?? 8
    if (password.length < min) return setError(`Please use at least ${min} characters.`)
    if (password !== confirm) return setError("The passwords don't match.")
    setBusy(true)
    try {
      const res = await staffInviteApi(reset ? 'reset-accept' : 'accept', { token, password })
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email: res.email, password })
      if (!signInErr) reportLogin()
      navigate(signInErr ? '/login' : '/slips', { replace: true })
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }

  const roleLabel = ROLES.find(r => r.value === info?.role)?.label ?? info?.role
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
        {!info && !error && <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" /></div>}
        {!info && error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

        {info && !info.valid && (
          <div className="text-center">
            <h1 className="text-xl font-bold text-gray-900 mb-2">This link doesn't work</h1>
            <p className="text-sm text-gray-600 mb-4">It has expired, was already used, or was replaced by a newer one. Ask the owner of {info.salonName} to send you a new {reset ? 'reset link' : 'invite'}.</p>
            <Link to="/login" className="text-sm font-medium text-pink-600 hover:underline">Already set up? Log in</Link>
          </div>
        )}

        {info?.valid && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-pink-600">{info.salonName}</p>
              <h1 className="text-2xl font-bold text-gray-900 mt-1">{reset ? 'Choose a new password' : `Welcome, ${info.name.split(' ')[0]}!`}</h1>
              <p className="text-sm text-gray-600 mt-1">{reset ? 'Pick a new password for your login. You will be signed in afterwards.' : <>Choose a password to finish setting up your login as <b>{roleLabel}</b>.</>}</p>
            </div>
            <div className="text-sm bg-gray-50 rounded-lg px-3 py-2">
              <span className="text-gray-500">{reset ? 'Login' : 'Your login'}: </span><span className="font-medium text-gray-900 break-all">{info.email}</span>
            </div>
            <div className="relative">
              <input required autoFocus type={show ? 'text' : 'password'} autoComplete="new-password" placeholder={`Choose a password (${info.minLength}+ characters)`}
                value={password} onChange={e => setPassword(e.target.value)} className={`${INPUT} pr-10`} />
              <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600">
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <input required type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="Type it again" value={confirm} onChange={e => setConfirm(e.target.value)} className={INPUT} />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" disabled={busy} className="bg-pink-600 text-white rounded-lg px-4 py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
              {busy && <Loader2 size={16} className="animate-spin" />} {reset ? 'Save new password' : 'Create my login'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
