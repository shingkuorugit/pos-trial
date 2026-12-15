import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, CalendarCheck, AlertTriangle, Clock } from 'lucide-react'
import BookShell from './BookShell.jsx'
import { bookingApi } from './bookingApi.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'

const BTN = 'w-full bg-pink-600 text-white py-3 rounded-full font-semibold hover:bg-pink-700 disabled:opacity-60'
const longDate = d => formatDateLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })

/**
 * /book/waitlist — the links in the waitlist emails.
 *   ?t=<offer token>            "Take this time" (shows the offer, the button books it)
 *   ?t=<offer token>&leave=1    leave the waitlist from an offer email
 *   ?leave=<entry token>        leave the waitlist from the confirmation email
 */
export default function WaitlistOffer() {
  const [params] = useSearchParams()
  const offerToken = params.get('t') ?? ''
  const leaveParam = params.get('leave') ?? ''
  const leaveMode = !!leaveParam
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null) // { kind: 'booked'|'left'|'taken', ... }

  useEffect(() => {
    if (!offerToken) return undefined
    let alive = true
    bookingApi('waitlist-offer-info', { token: offerToken })
      .then(r => { if (alive) setInfo(r) })
      .catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [offerToken])

  async function claim() {
    setBusy(true); setError('')
    try {
      const r = await bookingApi('waitlist-claim', { token: offerToken })
      setResult({ kind: 'booked', ...r })
    } catch (err) {
      if (err.code === 'TAKEN' || err.code === 'EXPIRED' || err.code === 'DONE') setResult({ kind: err.code.toLowerCase(), message: err.message })
      else setError(err.message)
    }
    setBusy(false)
  }
  async function leave() {
    setBusy(true); setError('')
    try {
      await bookingApi('waitlist-leave', offerToken && leaveParam === '1' ? { offerToken } : { leaveToken: leaveParam })
      setResult({ kind: 'left' })
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  const shell = children => (
    <BookShell salonName={info?.salonName} brand={info?.brand} title="Waitlist">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">{children}</div>
    </BookShell>
  )

  if (result?.kind === 'booked') {
    const s = result.summary
    return shell(<>
      <p className="font-semibold text-gray-900 flex items-center gap-1.5"><CalendarCheck size={18} className="text-green-600" /> {result.moved ? 'Your booking has moved' : "You're booked"}</p>
      {s?.date && <p className="text-gray-700">{longDate(s.date)} at {formatMinutes(s.start)}</p>}
      {s?.guests?.[0]?.services?.length > 0 && <p className="text-sm text-gray-600">{s.guests[0].services.map(x => x.name).join(', ')}</p>}
      <p className="text-sm text-gray-600">We've emailed you the details. Your booking ID is <strong>{result.code}</strong>.</p>
      <Link to={`/book/manage?code=${result.code}`} className="text-pink-600 font-semibold hover:underline text-sm">Manage booking</Link>
    </>)
  }
  if (result?.kind === 'left') {
    return shell(<>
      <p className="font-semibold text-gray-900">You've left the waitlist</p>
      <p className="text-sm text-gray-600">We won't email you about openings for that request. You can still book any time.</p>
      <Link to="/book" className="text-pink-600 font-semibold hover:underline text-sm">Book an appointment</Link>
    </>)
  }
  if (result) {
    return shell(<>
      <p className="font-semibold text-gray-900 flex items-center gap-1.5"><Clock size={18} className="text-amber-600" /> {result.kind === 'taken' ? 'That time was just taken' : result.kind === 'expired' ? 'This offer has expired' : 'Nothing to do here'}</p>
      <p className="text-sm text-gray-600">{result.message}</p>
      <Link to="/book" className="text-pink-600 font-semibold hover:underline text-sm">Book an appointment</Link>
    </>)
  }

  // Leave from the confirmation email (no offer to show)
  if (leaveMode && !offerToken) {
    return shell(<>
      <p className="font-semibold text-gray-900">Leave the waitlist?</p>
      <p className="text-sm text-gray-600">We'll stop looking for an earlier time for this request.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="button" onClick={leave} disabled={busy} className={BTN}>{busy ? '…' : 'Leave the waitlist'}</button>
    </>)
  }

  if (!offerToken) return shell(<p className="text-sm text-gray-600">This link is not valid.</p>)
  if (error && !info) {
    return shell(<>
      <p className="font-semibold text-gray-900 flex items-center gap-1.5"><AlertTriangle size={18} className="text-amber-600" /> We couldn't open this link</p>
      <p className="text-sm text-gray-600">{error}</p>
      <Link to="/book" className="text-pink-600 font-semibold hover:underline text-sm">Book an appointment</Link>
    </>)
  }
  if (!info) return shell(<p className="flex items-center gap-2 text-gray-600"><Loader2 size={18} className="animate-spin" /> One moment…</p>)

  if (leaveMode) {
    return shell(<>
      <p className="font-semibold text-gray-900">Leave the waitlist?</p>
      <p className="text-sm text-gray-600">We'll stop looking for a time for {info.services || 'this request'}.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="button" onClick={leave} disabled={busy} className={BTN}>{busy ? '…' : 'Leave the waitlist'}</button>
    </>)
  }

  if (info.state !== 'open') {
    const msg = info.state === 'claimed' ? 'You have already taken this time.'
      : info.state === 'done' ? "You're no longer on the waitlist for this request."
        : info.state === 'taken' ? "That time was just taken. You're still on the waitlist and we'll email you if another time opens."
          : "This offer has expired. You're still on the waitlist and we'll email you if another time opens."
    return shell(<>
      <p className="font-semibold text-gray-900 flex items-center gap-1.5"><Clock size={18} className="text-amber-600" /> {info.state === 'claimed' ? 'Already booked' : 'This time is no longer available'}</p>
      <p className="text-sm text-gray-600">{msg}</p>
      <Link to="/book" className="text-pink-600 font-semibold hover:underline text-sm">Book an appointment</Link>
    </>)
  }

  return shell(<>
    <p className="font-semibold text-gray-900">A time opened up, {info.firstName}</p>
    <p className="text-lg text-gray-900">{longDate(info.date)} at {formatMinutes(info.start)}</p>
    {info.services && <p className="text-sm text-gray-600">{info.services}</p>}
    {info.replacing && <p className="text-sm text-gray-600">Taking it moves your current booking to this earlier time. Your booking ID stays the same.</p>}
    <p className="text-xs text-gray-500">The first person to press the button gets this time.</p>
    {error && <p className="text-sm text-red-600">{error}</p>}
    <button type="button" onClick={claim} disabled={busy} className={BTN}>{busy ? '…' : 'Take this time'}</button>
    <Link to={`/book/waitlist?t=${offerToken}&leave=1`} className="text-center text-sm text-gray-500 hover:underline">Not interested? Leave the waitlist</Link>
  </>)
}
