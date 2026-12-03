import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, MailX, MailCheck } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi } from './bookingApi.js'

/**
 * /book/unsubscribe?t=<token> — the "Unsubscribe" link in promotion / invite
 * emails (api/_lib/marketingEmail.mjs). Nothing changes until the client taps
 * the button (email scanners open links on their own); mail apps' own one-click
 * unsubscribe goes straight to the API instead.
 */
export default function Unsubscribe() {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    bookingApi('unsubscribe', { token }).then(setData).catch(err => setError(err.message))
  }, [token])

  async function change(what) {
    setBusy(true); setError('')
    try { setData(await bookingApi('unsubscribe', { token, do: what })) } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const salon = data?.salonName || 'the salon'
  return (
    <BookShell salonName={data?.salonName} brand={data?.brand} gtmId={data?.tracking?.gtmId} title="Email preferences">
      <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col items-center gap-3">
        {!data && !error && <Loader2 className="animate-spin text-gray-400" />}
        {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}

        {data?.test && (
          <p className="text-sm text-gray-600">This is the unsubscribe page from a <b>test email</b>. Clients who tap the link see the button to unsubscribe here.</p>
        )}

        {data && !data.test && data.valid === false && (
          <>
            <p className="font-semibold text-gray-900">This link isn't valid</p>
            <p className="text-sm text-gray-600">Please contact {salon} and we'll update your email preferences for you.</p>
          </>
        )}

        {data?.valid && data.subscribed && (
          <>
            <MailCheck className="text-pink-600" size={36} />
            <p className="font-semibold text-gray-900 text-lg">Unsubscribe from {salon} emails?</p>
            <p className="text-sm text-gray-600">You'll stop getting news and offers. You'll still get emails about appointments you book.</p>
            <button type="button" disabled={busy} onClick={() => change('unsubscribe')}
              className="mt-2 bg-pink-600 text-white rounded-xl px-6 py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center gap-2">
              {busy && <Loader2 size={18} className="animate-spin" />} Unsubscribe
            </button>
          </>
        )}

        {data?.valid && !data.subscribed && (
          <>
            <MailX className="text-gray-400" size={36} />
            <p className="font-semibold text-gray-900 text-lg">You're unsubscribed</p>
            <p className="text-sm text-gray-600">You won't get news or offers from {salon} by email. You'll still get emails about appointments you book.</p>
            <button type="button" disabled={busy} onClick={() => change('resubscribe')}
              className="mt-2 text-sm text-pink-600 font-medium hover:underline disabled:opacity-60">
              Changed your mind? Subscribe again
            </button>
          </>
        )}

        <Link to="/book" className="mt-3 text-sm text-gray-500 hover:text-pink-600 hover:underline">Book an appointment</Link>
      </div>
    </BookShell>
  )
}
