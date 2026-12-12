import { useState } from 'react'
import { Eye, EyeOff, Loader2, UserCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { bookingApi, saveSession } from './bookingApi.js'
import { emailCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
export const PASSWORD_MIN = 8

export function PasswordInput({ value, onChange, autoComplete, placeholder = 'Password', id }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input id={id} required type={show ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder}
        value={value} onChange={e => onChange(e.target.value)} className={`${INPUT} pr-11`} />
      <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-700">
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  )
}

function RememberBox({ checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-700 select-none">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="w-4 h-4 accent-pink-600" />
      Keep me signed in on this device
    </label>
  )
}

/**
 * "Send me news and offers" — marketing consent (CASL: unticked by default,
 * names who is asking, says it can be withdrawn). Ticking only ever opts in.
 */
export function MarketingCheckbox({ checked, onChange, salonName }) {
  return (
    <label className="flex items-start gap-2 text-sm text-gray-700 select-none">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0 accent-pink-600" />
      <span>
        Email me news and special offers from {salonName || 'the salon'}.
        <span className="block text-xs text-gray-500">Optional. You can unsubscribe at any time.</span>
      </span>
    </label>
  )
}

/**
 * "Continue with Google" — a plain link: the browser goes to the salon's own /api/booking, then to
 * Google, then back to /book/google. Only rendered when the salon has turned Google sign-in on.
 */
export function GoogleButton({ remember = true, label = 'Continue with Google', extra = {}, onClick, dark = false }) {
  const q = new URLSearchParams({ google: 'start', remember: remember ? '1' : '0', ...extra })
  return (
    <a href={`/api/booking?${q}`} onClick={onClick}
      className={`w-full rounded-xl py-3 text-sm font-semibold flex items-center justify-center gap-2.5 ${dark ? 'bg-gray-900 text-white hover:bg-black' : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50'}`}>
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.6z" />
        <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
      </svg>
      {label}
    </a>
  )
}

export function OrDivider() {
  return <div className="flex items-center gap-3 text-xs text-gray-400"><span className="flex-1 h-px bg-gray-200" />or<span className="flex-1 h-px bg-gray-200" /></div>
}

/** Email + password sign-in. Calls onSignedIn() once the session is saved. */
export function LoginForm({ onSignedIn, defaultEmail = '', googleEnabled = false }) {
  const [email, setEmail] = useState(defaultEmail)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const res = await bookingApi('account-login', { email, password, remember })
      saveSession(res.session, res.remember)
      onSignedIn()
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {googleEnabled && <><GoogleButton remember={remember} /><OrDivider /></>}
      <input required type="email" autoComplete="email" placeholder="Email" value={email}
        onChange={e => setEmail(emailCase(e.target.value))} className={INPUT} />
      <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
      <RememberBox checked={remember} onChange={setRemember} />
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <button type="submit" disabled={busy}
        className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
        {busy && <Loader2 size={18} className="animate-spin" />} Log in
      </button>
      <p className="text-xs text-gray-500 text-center"><Link to="/book/forgot" className="text-pink-600 font-semibold hover:underline">Forgot your password?</Link></p>
    </form>
  )
}

/**
 * "Create an account" using one of the client's own bookings (its manage
 * token) as proof. The login email is the booking email.
 */
export function CreateAccountForm({ token, code, email, onCreated, title = 'Create an account', intro, salonName, hideMarketing = false }) {
  const [password, setPassword] = useState('')
  const [optIn, setOptIn] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [codeSent, setCodeSent] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    if (password !== confirm) return setError("The passwords don't match.")
    setBusy(true)
    try {
      const res = await bookingApi('account-create', { token, code, password, remember, marketingOptIn: !hideMarketing && optIn })
      saveSession(res.session, res.remember)
      setCodeSent(!!res.verifyEmailSent)
      setDone(true)
      onCreated?.()
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="bg-green-50 border border-green-200 rounded-2xl p-4 text-sm text-green-900 flex items-start gap-2">
        <UserCheck size={18} className="mt-0.5 shrink-0" />
        <span>Your account is ready. You can see all your appointments and visit history under <b>My Appointments</b>.{codeSent && <> We emailed a 6-digit code to {email} — enter it there to verify your email.</>}</span>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-3">
      <div>
        <p className="font-semibold text-gray-900">{title}</p>
        <p className="text-sm text-gray-600 mt-0.5">
          {intro ?? 'See your appointments and visit history any time, and book faster next time.'}
        </p>
      </div>
      {email && (
        <div className="text-sm bg-gray-50 rounded-xl px-3 py-2">
          <span className="text-gray-500">Your login: </span><span className="font-medium text-gray-900 break-all">{email}</span>
        </div>
      )}
      <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder={`Choose a password (${PASSWORD_MIN}+ characters)`} />
      <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Type it again" />
      <RememberBox checked={remember} onChange={setRemember} />
      {!hideMarketing && <MarketingCheckbox checked={optIn} onChange={setOptIn} salonName={salonName} />}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <button type="submit" disabled={busy}
        className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
        {busy && <Loader2 size={18} className="animate-spin" />} Create account
      </button>
    </form>
  )
}

/** One-box version for the booking confirmation: password + Save, login = the booking email. */
export function QuickAccountForm({ token, code, onCreated, salonName, showMarketing = false, googleHint = false }) {
  const [password, setPassword] = useState('')
  const [optIn, setOptIn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    setBusy(true)
    try {
      const res = await bookingApi('account-create', { token, code, password, remember: true, marketingOptIn: showMarketing && optIn })
      saveSession(res.session, res.remember)
      onCreated?.(res)
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <div className="flex-1 min-w-0">
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder={`${PASSWORD_MIN}+ characters`} />
        </div>
        <button type="submit" disabled={busy}
          className="shrink-0 bg-pink-800 text-white rounded-xl px-5 font-semibold hover:bg-pink-900 disabled:opacity-60 flex items-center gap-2">
          {busy && <Loader2 size={16} className="animate-spin" />} Save
        </button>
      </div>
      {googleHint && <p className="text-xs text-gray-500">Not your email? Use <b>Save with Google</b> above instead: your Google email replaces it.</p>}
      {showMarketing && <MarketingCheckbox checked={optIn} onChange={setOptIn} salonName={salonName} />}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
    </form>
  )
}
