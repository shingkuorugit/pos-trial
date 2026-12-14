import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, MailCheck } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi, saveSession } from './bookingApi.js'
import { PasswordInput, PASSWORD_MIN } from './AccountForms.jsx'
import { emailCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

/** /book/forgot — ask for a password reset link by email. */
export function ForgotPassword() {
  const [salon, setSalon] = useState(null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => { bookingApi('config').then(setSalon).catch(() => setSalon({})) }, [])

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('')
    try { setResult(await bookingApi('account-forgot', { email })) } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <BookShell salonName={salon?.salonName} brand={salon?.brand} gtmId={salon?.tracking?.gtmId} title="Forgot password">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
        {result?.emailed ? (
          <>
            <p className="font-semibold text-gray-900 flex items-center gap-1.5"><MailCheck size={18} className="text-green-600" /> Check your email</p>
            <p className="text-sm text-gray-600">If there is an account for <b className="break-all">{email}</b>, we sent a link to choose a new password. It works for 1 hour. Check your spam folder if it does not arrive.</p>
            <Link to="/book/account" className="text-pink-600 font-semibold hover:underline text-sm">Back to log in</Link>
          </>
        ) : result ? (
          <>
            <p className="font-semibold text-gray-900">Please call the salon</p>
            <p className="text-sm text-gray-600">We cannot send emails yet. Call the salon and we will reset your login for you.</p>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <div>
              <p className="font-semibold text-gray-900">Forgot your password?</p>
              <p className="text-sm text-gray-600 mt-0.5">Enter the email you log in with and we will send you a link to choose a new one.</p>
            </div>
            <input required type="email" autoComplete="email" placeholder="Email" value={email} onChange={e => setEmail(emailCase(e.target.value))} className={INPUT} />
            {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
            <button type="submit" disabled={busy}
              className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
              {busy && <Loader2 size={18} className="animate-spin" />} Email me a link
            </button>
            <Link to="/book/account" className="text-sm text-gray-500 hover:underline text-center">Back to log in</Link>
          </form>
        )}
      </div>
    </BookShell>
  )
}

/** /book/reset?t=<token> — choose a new password from the emailed link. */
export function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { bookingApi('account-reset-info', { token }).then(setInfo).catch(err => setError(err.message)) }, [token])

  async function submit(e) {
    e.preventDefault(); setError('')
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    if (password !== confirm) return setError("The passwords don't match.")
    setBusy(true)
    try {
      const res = await bookingApi('account-reset', { token, password, remember: true })
      saveSession(res.session, res.remember)
      navigate('/book/account')
    } catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <BookShell salonName={info?.salonName} brand={info?.brand} gtmId={info?.tracking?.gtmId} title="Choose a new password">
      {!info && !error && <div className="py-16 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>}
      {!info && error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      {info?.test && <div className="bg-white rounded-2xl border border-gray-200 p-6 text-sm text-gray-600">This is the reset page from a <b>test email</b>.</div>}
      {info && !info.test && !info.valid && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col gap-2">
          <p className="font-semibold text-gray-900">This link has expired or was already used</p>
          <Link to="/book/forgot" className="text-pink-600 font-semibold hover:underline text-sm">Send me a new link</Link>
        </div>
      )}
      {info?.valid && (
        <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
          <div>
            <p className="font-semibold text-gray-900">Choose a new password</p>
            <p className="text-sm text-gray-600 mt-0.5">For <b className="break-all">{info.email}</b>. You will be signed out on other devices.</p>
          </div>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder={`New password (${PASSWORD_MIN}+ characters)`} />
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Type it again" />
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <button type="submit" disabled={busy}
            className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
            {busy && <Loader2 size={18} className="animate-spin" />} Save password
          </button>
        </form>
      )}
    </BookShell>
  )
}
