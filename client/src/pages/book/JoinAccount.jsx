import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi, saveSession, getSession } from './bookingApi.js'
import { PasswordInput, MarketingCheckbox, PASSWORD_MIN } from './AccountForms.jsx'

/**
 * /book/join?t=<token> — "Create your online account" link emailed to clients
 * imported from a previous system (Clients → Email clients → invite). The
 * emailed token proves who they are; their login is the email it was sent to.
 */
export default function JoinAccount() {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [optIn, setOptIn] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    bookingApi('invite-info', { token }).then(setInfo).catch(err => setError(err.message))
  }, [token])

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    if (password !== confirm) return setError("The passwords don't match.")
    setBusy(true)
    try {
      const res = await bookingApi('account-join', { token, password, remember: true, marketingOptIn: optIn })
      saveSession(res.session, res.remember)
      navigate('/book/account')
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }

  const salon = info?.salonName || 'the salon'
  return (
    <BookShell salonName={info?.salonName} brand={info?.brand} gtmId={info?.tracking?.gtmId} title="Create your account">
      {!info && !error && <div className="py-16 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>}
      {!info && error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}

      {info?.test && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-sm text-gray-600">
          This is the sign-up page from a <b>test email</b>. Each client's own link shows their email address here and lets them choose a password.
        </div>
      )}

      {info && !info.test && !info.valid && (
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col gap-2">
          {info.hasAccount ? (
            <>
              <p className="font-semibold text-gray-900">You already have an account</p>
              <Link to="/book/account" className="text-pink-600 font-semibold hover:underline">Log in</Link>
            </>
          ) : (
            <>
              <p className="font-semibold text-gray-900">This link has expired or was already used</p>
              <p className="text-sm text-gray-600">Please contact {salon} for a new one, or create an account after your next online booking.</p>
            </>
          )}
        </div>
      )}

      {info?.valid && (
        getSession() ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-6 text-sm text-gray-600">
            Someone is already logged in on this device. <Link to="/book/account" className="text-pink-600 font-semibold hover:underline">Go to My Appointments</Link>,
            log out there, then open the link from your email again.
          </div>
        ) : (
          <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
            <div>
              <p className="text-lg font-semibold text-gray-900">Welcome{info.firstName ? `, ${info.firstName}` : ''}!</p>
              <p className="text-sm text-gray-600 mt-0.5">Choose a password to see your appointments and visit history at {salon}, and to book faster.</p>
            </div>
            <div className="text-sm bg-gray-50 rounded-xl px-3 py-2">
              <span className="text-gray-500">Your login: </span><span className="font-medium text-gray-900 break-all">{info.email}</span>
            </div>
            <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder={`Choose a password (${PASSWORD_MIN}+ characters)`} />
            <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Type it again" />
            <MarketingCheckbox checked={optIn} onChange={setOptIn} salonName={info.salonName} />
            {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
            <button type="submit" disabled={busy}
              className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
              {busy && <Loader2 size={18} className="animate-spin" />} Create account
            </button>
            <p className="text-xs text-gray-500 text-center">
              By creating an account, you agree to our <Link to="/book/terms" target="_blank" rel="noopener" className="text-pink-600 hover:underline">Terms</Link> and{' '}
              <Link to="/book/privacy" target="_blank" rel="noopener" className="text-pink-600 hover:underline">Privacy Policy</Link>.
            </p>
          </form>
        )
      )}
    </BookShell>
  )
}
