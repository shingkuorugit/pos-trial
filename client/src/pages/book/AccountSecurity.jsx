import { useState } from 'react'
import { Loader2, MailCheck, Mail, Check, LogOut, Download, Trash2 } from 'lucide-react'
import { bookingApi, getSession, saveContact } from './bookingApi.js'
import { PasswordInput } from './AccountForms.jsx'
import { emailCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

/** Six-digit code box + button, shared by "verify my email" and "confirm my new email". */
function CodeEntry({ onSubmit, busy, label }) {
  const [code, setCode] = useState('')
  return (
    <form onSubmit={e => { e.preventDefault(); onSubmit(code) }} className="flex gap-2">
      <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" aria-label="6-digit code"
        className={`${INPUT} tracking-widest text-center font-semibold`} />
      <button type="submit" disabled={busy || code.length !== 6}
        className="shrink-0 bg-pink-600 text-white rounded-xl px-4 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center gap-2">
        {busy && <Loader2 size={16} className="animate-spin" />} {label}
      </button>
    </form>
  )
}

/** Always shown next to the account email: Verified, or Unverified with a button that emails a verify link + code. */
export function EmailStatus({ verified, emailEnabled }) {
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  async function send() {
    setSending(true); setError('')
    try { await bookingApi('account-verify-send', { session: getSession() }); setSent(true) } catch (err) { setError(err.message) }
    setSending(false)
  }
  if (verified) return <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 rounded-full px-2 py-0.5"><Check size={12} /> Verified</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-xs font-semibold text-amber-800 bg-amber-50 rounded-full px-2 py-0.5">Unverified</span>
      {emailEnabled ? (
        sent
          ? <span className="text-xs text-green-700">Check your email: tap the link or enter the code.</span>
          : <button type="button" onClick={send} disabled={sending} className="text-xs font-semibold text-pink-700 hover:underline disabled:opacity-60">{sending ? 'Sending…' : 'Verify email'}</button>
      ) : <span className="text-xs text-gray-500">Ask the salon to verify it.</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  )
}

/** Shown on My Appointments until the account's email is verified (migration 047). */
export function VerifyEmailCard({ email, onVerified }) {
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send() {
    setSending(true); setError('')
    try { await bookingApi('account-verify-send', { session: getSession() }); setSent(true) } catch (err) { setError(err.message) }
    setSending(false)
  }
  async function verify(code) {
    setBusy(true); setError('')
    try {
      const res = await bookingApi('account-verify', { session: getSession(), code })
      onVerified(res.profile)
    } catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <div className="bg-pink-50 border border-pink-200 rounded-2xl p-4 flex flex-col gap-3">
      <div>
        <p className="font-semibold text-gray-900 flex items-center gap-1.5"><MailCheck size={18} className="text-pink-600" /> Verify your email</p>
        <p className="text-sm text-gray-700 mt-0.5">
          We email a 6-digit code to <b className="break-all">{email}</b> to make sure it is really yours. Your visit history shows once it is verified.
        </p>
      </div>
      <CodeEntry onSubmit={verify} busy={busy} label="Verify" />
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <button type="button" onClick={send} disabled={sending} className="text-sm font-semibold text-pink-700 hover:underline text-left disabled:opacity-60">
        {sending ? 'Sending…' : sent ? 'Code sent. Send a new one' : 'Email me a code'}
      </button>
    </div>
  )
}

/** "Change email": password + new address, then the code that was emailed to the new address. */
export function ChangeEmail({ onChanged }) {
  const [step, setStep] = useState('closed') // closed | form | code | done
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function reset() { setStep('closed'); setEmail(''); setPassword(''); setError(''); setBusy(false) }

  async function request(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await bookingApi('account-email-change', { session: getSession(), password, newEmail: email })
      setStep('code')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  async function confirm(code) {
    setBusy(true); setError('')
    try {
      const res = await bookingApi('account-email-confirm', { session: getSession(), code })
      saveContact({ firstName: res.profile.firstName, lastName: res.profile.lastName, phone: res.profile.phone, email: res.profile.email })
      onChanged(res.profile)
      setStep('done'); setPassword('')
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <div className="p-4">
      {step === 'closed' && (
        <button type="button" onClick={() => setStep('form')} className="font-medium text-gray-900 flex items-center gap-1.5 hover:text-pink-700">
          <Mail size={16} className="text-pink-600" /> Change email
        </button>
      )}
      {step === 'form' && (
        <form onSubmit={request} className="flex flex-col gap-2.5">
          <p className="font-medium text-gray-900 flex items-center gap-1.5"><Mail size={16} className="text-pink-600" /> Change email</p>
          <p className="text-xs text-gray-500">This is also your login. We email a code to the new address first.</p>
          <input required type="email" autoComplete="email" placeholder="New email" value={email} onChange={e => setEmail(emailCase(e.target.value))} className={INPUT} />
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" placeholder="Your password" />
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={reset} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Cancel</button>
            <button type="submit" disabled={busy} className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">
              {busy ? 'Sending…' : 'Send code'}
            </button>
          </div>
        </form>
      )}
      {step === 'code' && (
        <div className="flex flex-col gap-2.5">
          <p className="font-medium text-gray-900">Check your new inbox</p>
          <p className="text-sm text-gray-600">We sent a 6-digit code to <b className="break-all">{email}</b>.</p>
          <CodeEntry onSubmit={confirm} busy={busy} label="Confirm" />
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <button type="button" onClick={reset} className="text-sm text-gray-500 hover:underline text-left">Cancel</button>
        </div>
      )}
      {step === 'done' && (
        <p className="text-sm text-green-700 flex items-center gap-1"><Check size={14} /> Email changed. Use it to log in from now on. Offers and news are switched off until you tick them again.</p>
      )}
    </div>
  )
}

/** Sign out everywhere, download my data, delete my online login. */
export function AccountPrivacy({ data, onSignedOut }) {
  const [step, setStep] = useState('closed') // closed | delete
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function signOutAll() {
    setBusy(true); setError('')
    try { await bookingApi('account-signout-all', { session: getSession() }); onSignedOut() } catch (err) { setError(err.message); setBusy(false) }
  }
  async function del(e) {
    e.preventDefault(); setBusy(true); setError('')
    try { await bookingApi('account-delete', { session: getSession(), password }); onSignedOut() } catch (err) { setError(err.message); setBusy(false) }
  }
  function download() {
    const out = { exportedAt: new Date().toISOString(), profile: data.profile, upcomingAppointments: data.upcoming, visitHistory: data.historyLocked ? 'Verify your email to include it.' : data.history }
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a'); a.href = url; a.download = 'my-salon-data.json'; a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="p-4 flex flex-col gap-3">
      <button type="button" onClick={signOutAll} disabled={busy} className="font-medium text-gray-900 flex items-center gap-1.5 hover:text-pink-700 text-left disabled:opacity-60">
        <LogOut size={16} className="text-pink-600" /> Sign out of all devices
      </button>
      <button type="button" onClick={download} className="font-medium text-gray-900 flex items-center gap-1.5 hover:text-pink-700 text-left">
        <Download size={16} className="text-pink-600" /> Download my data
      </button>
      {step === 'closed' ? (
        <button type="button" onClick={() => setStep('delete')} className="font-medium text-red-700 flex items-center gap-1.5 hover:underline text-left">
          <Trash2 size={16} /> Delete my online account
        </button>
      ) : (
        <form onSubmit={del} className="flex flex-col gap-2.5 bg-red-50 rounded-xl p-3">
          <p className="text-sm text-red-800">This deletes your login. Your appointments and visits stay with the salon. You can create a new account after a future booking.</p>
          {data.profile?.hasPassword !== false && <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" placeholder="Your password" />}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setStep('closed'); setPassword(''); setError('') }} className="flex-1 bg-white border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Keep</button>
            <button type="submit" disabled={busy} className="flex-1 bg-red-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-red-700 disabled:opacity-60">{busy ? 'Deleting…' : 'Delete account'}</button>
          </div>
        </form>
      )}
      {step === 'closed' && error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
