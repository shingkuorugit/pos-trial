import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, Loader2 } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi, saveSession } from './bookingApi.js'
import { GoogleButton, MarketingCheckbox, PasswordInput, PASSWORD_MIN } from './AccountForms.jsx'
import { formatDateLabel } from '../../utils/schedule.mjs'
import PointsCard from './PointsCard.jsx'

/**
 * /book/claim?t=<manage token>&code=<booking ID>: "Claim my credits" from the confirmation email.
 * Creates the client's online account for that booking (password or Google), same proof
 * as the account offer right after booking.
 */
export default function ClaimCredits() {
  const params = new URLSearchParams(window.location.search)
  const token = params.get('t') ?? ''
  const code = (params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  const navigate = useNavigate()
  const [info, setInfo] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [password, setPassword] = useState('')
  const [optIn, setOptIn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    bookingApi('claim-info', { token, code })
      .then(setInfo)
      .catch(err => setLoadError(err.status === 404 ? "We couldn't find this booking. The link may be incomplete: try it again from your email." : err.message))
  }, [token, code])

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (password.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    setBusy(true)
    try {
      const res = await bookingApi('account-create', { token, code, password, remember: true, marketingOptIn: optIn })
      saveSession(res.session, res.remember)
      navigate('/book/account')
    } catch (err) {
      setError(err.message); setBusy(false)
    }
  }

  const credits = info?.credits ?? 0
  const first = info?.firstName
  return (
    <BookShell title="Rewards" salonName={info?.salonName} brand={info?.brand} gtmId={info?.tracking?.gtmId} googleEnabled={info?.googleEnabled}>
      {loadError ? (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center text-gray-700">
          <p>{loadError}</p>
          <Link to="/book/account" className="inline-block mt-4 font-semibold text-pink-700 underline">Log in instead</Link>
        </div>
      ) : !info ? (
        <div className="flex items-center justify-center gap-2 py-20 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading…</div>
      ) : info.mismatch && !info.hasAccount ? (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center">
          <h1 className="book-heading text-3xl font-semibold text-gray-900">Ask the salon for an invite</h1>
          <p className="text-gray-600 mt-2">You may already be a client here with a different email. Ask the salon to send you an invite to create your account.</p>
        </div>
      ) : info.expired && !info.hasAccount ? (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center">
          <h1 className="book-heading text-3xl font-semibold text-gray-900">This link has expired</h1>
          <p className="text-gray-600 mt-2">Links from a booking email work until 30 days after the visit. Ask the salon to send you an invite, or create an account with your next booking.</p>
          <Link to="/book" className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-pink-600 px-8 font-semibold text-white hover:bg-pink-700">Book a visit</Link>
        </div>
      ) : info.hasAccount ? (
        <div className="bg-white rounded-3xl border border-gray-200 p-6 text-center">
          <h1 className="book-heading text-3xl font-semibold text-gray-900">You already have an account</h1>
          <p className="text-gray-600 mt-2">Log in to see your visits{credits > 0 ? ' and credits' : ''}.</p>
          <Link to="/book/account" className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-pink-600 px-8 font-semibold text-white hover:bg-pink-700">Log in</Link>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {credits > 0 && (
            <PointsCard earned={0} pending={credits} goal={info.goal ?? 0} value={info.value ?? 0} how={false}
              when={info.date ? `your ${formatDateLabel(info.date, { month: 'short', day: 'numeric' })} visit` : 'this visit'} />
          )}
          <div className="text-center px-2">
            <h1 className="book-heading text-3xl font-semibold text-gray-900">
              {credits > 0 ? `Claim your credits${first ? `, ${first}` : ''}` : `Create your account${first ? `, ${first}` : ''}`}
            </h1>
            <p className="text-gray-600 mt-2">
              {info.date ? `From your booking on ${formatDateLabel(info.date, { weekday: 'short', month: 'short', day: 'numeric' })}. ` : ''}Choose how you&apos;ll sign in next time.
            </p>
          </div>

          <div className="bg-white rounded-3xl border border-gray-200 p-5 flex flex-col gap-4">
            <form onSubmit={submit} className="flex flex-col gap-3">
              <div>
                <p className="text-sm text-gray-500">Email</p>
                <p className="font-semibold text-gray-900 break-words">{info.email}</p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-gray-800">Create a password</span>
                <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder={`${PASSWORD_MIN}+ characters`} />
              </label>
              <MarketingCheckbox checked={optIn} onChange={setOptIn} salonName={info.salonName} />
              {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
              <button type="submit" disabled={busy}
                className="w-full min-h-12 rounded-full bg-pink-600 text-white font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
                {busy && <Loader2 size={18} className="animate-spin" />} {credits > 0 ? 'Claim my credits' : 'Create my account'}
              </button>
            </form>
            {info.googleEnabled && (
              <>
                <div className="flex items-center gap-3 text-xs font-semibold text-gray-400"><span className="flex-1 h-px bg-gray-200" />OR<span className="flex-1 h-px bg-gray-200" /></div>
                <GoogleButton label="Continue with Google" extra={{ token, code }} />
              </>
            )}
          </div>

          <ul className="flex flex-col gap-2 px-1 text-gray-700">
            {credits > 0 && <li className="flex gap-2"><Check size={18} className="text-pink-700 shrink-0 mt-0.5" /> Credits on every visit, added when you pay{info.goalText ? `: ${info.goalText.replace(/\.$/, '').replace(/^Reach/, 'reach')}` : ''}</li>}
            <li className="flex gap-2"><Check size={18} className="text-pink-700 shrink-0 mt-0.5" /> Change or cancel bookings in a tap</li>
            <li className="flex gap-2"><Check size={18} className="text-pink-700 shrink-0 mt-0.5" /> Your details filled in next time you book</li>
          </ul>
        </div>
      )}
    </BookShell>
  )
}
