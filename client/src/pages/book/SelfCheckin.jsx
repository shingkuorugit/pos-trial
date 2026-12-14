import { useEffect, useState } from 'react'
import { Loader2, CheckCircle2, Clock, AlertTriangle } from 'lucide-react'
import BookShell from './BookShell.jsx'
import PhoneField from '../../components/PhoneField.jsx'
import { bookingApi } from './bookingApi.js'
import { formatMinutes } from '../../utils/schedule.mjs'
import { nameCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-4 py-3 text-lg bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

function Message({ r }) {
  const who = r.techs?.length ? ` with ${r.techs.join(' and ')}` : ''
  if (r.state === 'ok') return <p><CheckCircle2 className="inline text-green-600 mr-1.5" size={20} /> You're checked in for <strong>{formatMinutes(r.time)}</strong>{who}. Please have a seat and we'll be with you shortly.</p>
  if (r.state === 'already') return <p><CheckCircle2 className="inline text-green-600 mr-1.5" size={20} /> You're already checked in for <strong>{formatMinutes(r.time)}</strong>. Please have a seat.</p>
  if (r.state === 'early') return <p><Clock className="inline text-amber-600 mr-1.5" size={20} /> Your appointment is at <strong>{formatMinutes(r.time)}</strong>. Check-in opens at {formatMinutes(r.from)}. Please come back then, or see the front desk.</p>
  return <p><AlertTriangle className="inline text-amber-600 mr-1.5" size={20} /> Your {formatMinutes(r.time)} booking is still waiting for the salon to confirm. Please see the front desk.</p>
}

/** /checkin — "I'm here": phone + first name finds today's booking and marks it arrived (owner switch, default off). */
export default function SelfCheckin() {
  const [salon, setSalon] = useState(null)
  const [phone, setPhone] = useState('')
  const [first, setFirst] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  useEffect(() => { bookingApi('checkin-config').then(setSalon).catch(() => setSalon({ enabled: false })) }, [])
  // The next person can start: the result clears itself after a while (shared tablet by the door)
  useEffect(() => {
    if (!done) return undefined
    const id = setTimeout(() => { setDone(null); setPhone(''); setFirst('') }, 20000)
    return () => clearTimeout(id)
  }, [done])

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { setDone(await bookingApi('checkin', { phone, firstName: first })) } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const shell = children => (
    <BookShell salonName={salon?.salonName} brand={salon?.brand} title="Check in">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 flex flex-col gap-4">{children}</div>
    </BookShell>
  )
  if (!salon) return shell(<p className="flex items-center gap-2 text-gray-600"><Loader2 size={18} className="animate-spin" /> One moment…</p>)
  if (!salon.enabled) return shell(<p className="text-gray-700">Self check-in isn't available. Please see the front desk{salon.phone ? ` or call ${salon.phone}` : ''}.</p>)

  if (done) {
    return shell(<>
      <h1 className="book-heading text-2xl font-semibold text-gray-900">Thanks, {done.firstName}!</h1>
      <div className="flex flex-col gap-3 text-gray-700">{done.results.map((r, i) => <Message key={i} r={r} />)}</div>
      <button type="button" onClick={() => { setDone(null); setPhone(''); setFirst('') }} className="self-start text-sm text-pink-600 font-semibold hover:underline">Next person</button>
    </>)
  }
  return shell(<>
    <h1 className="book-heading text-2xl font-semibold text-gray-900">Welcome! Check in</h1>
    <p className="text-sm text-gray-600">Enter the phone number and first name you booked with.</p>
    <form onSubmit={submit} className="flex flex-col gap-3">
      <PhoneField required placeholder="Mobile number" value={phone} onChange={setPhone} className={`${INPUT} flex`} />
      <input required autoComplete="off" placeholder="First name" value={first} onChange={e => setFirst(nameCase(e.target.value))} className={INPUT} />
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <button type="submit" disabled={busy} className="w-full bg-pink-600 text-white py-3.5 rounded-full text-lg font-semibold hover:bg-pink-700 disabled:opacity-60 inline-flex items-center justify-center gap-2">
        {busy && <Loader2 size={18} className="animate-spin" />} I'm here
      </button>
    </form>
    <p className="text-xs text-gray-500">No booking? Please see the front desk.</p>
  </>)
}
