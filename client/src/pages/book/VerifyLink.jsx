import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, MailCheck, AlertTriangle } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi } from './bookingApi.js'

/** /book/verify?t=<token> — the one-tap link in the "verify your email" message. */
export default function VerifyLink() {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const [state, setState] = useState({ status: 'working', salon: null, error: '' })

  useEffect(() => {
    let alive = true
    bookingApi('account-verify-link', { token })
      .then(r => { if (alive) setState({ status: 'done', salon: r, error: '' }) })
      .catch(err => { if (alive) setState({ status: 'error', salon: null, error: err.message }) })
    return () => { alive = false }
  }, [token])

  return (
    <BookShell salonName={state.salon?.salonName} brand={state.salon?.brand} title="Verify email">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
        {state.status === 'working' && <p className="flex items-center gap-2 text-gray-600"><Loader2 size={18} className="animate-spin" /> Verifying your email…</p>}
        {state.status === 'done' && (
          <>
            <p className="font-semibold text-gray-900 flex items-center gap-1.5"><MailCheck size={18} className="text-green-600" /> Your email is verified</p>
            <p className="text-sm text-gray-600">Thank you. You can close this page, or go to your account.</p>
            <Link to="/book/account" className="text-pink-600 font-semibold hover:underline text-sm">My appointments</Link>
          </>
        )}
        {state.status === 'error' && (
          <>
            <p className="font-semibold text-gray-900 flex items-center gap-1.5"><AlertTriangle size={18} className="text-amber-600" /> We couldn't verify this link</p>
            <p className="text-sm text-gray-600">{state.error}</p>
            <Link to="/book/account" className="text-pink-600 font-semibold hover:underline text-sm">Sign in</Link>
          </>
        )}
      </div>
    </BookShell>
  )
}
