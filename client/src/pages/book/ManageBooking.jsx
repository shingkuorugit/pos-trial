import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Loader2, Search, CalendarX, History, MessageSquare, PhoneCall } from 'lucide-react'
import PhoneField from '../../components/PhoneField.jsx'
import { formatDateLabel } from '../../utils/schedule.mjs'
import { bookingApi, loadSavedContact, getSession } from './bookingApi.js'
import { CreateAccountForm, GoogleButton } from './AccountForms.jsx'
import BookShell from './BookShell.jsx'
import DateTimePicker from './DateTimePicker.jsx'
import WaitlistCard from './WaitlistCard.jsx'
import { BookingSummary } from './BookingPage.jsx'
import { countdownText } from './visitParts.js'
import { nameCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

export default function ManageBooking() {
  const [salon, setSalon] = useState(null)
  // The "Manage booking" button in confirmation emails links here with ?code=<booking ID>,
  // which opens the booking straight away (the same as typing the ID).
  const [params] = useSearchParams()
  const linkContact = String(useLocation().state?.contact ?? '').slice(0, 120)
  const linkCode = (params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  const [form, setForm] = useState(() => {
    const saved = loadSavedContact()
    return { phone: saved?.phone ?? '', lastName: saved?.lastName ?? '', code: linkCode }
  })
  // 'code' = booking ID, 'phone' = phone + last name. Default to phone when this device remembers the client.
  const [method, setMethod] = useState(() => (linkCode ? 'code' : loadSavedContact()?.phone ? 'phone' : 'code'))
  const autoLooked = useRef(false)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState(null) // { upcoming, past, cutoffHours }
  const [rescheduling, setRescheduling] = useState(null) // token
  const [notice, setNotice] = useState('')

  useEffect(() => { bookingApi('config').then(setSalon).catch(() => setSalon({})) }, [])

  async function search(e) {
    e?.preventDefault()
    setError(''); setNotice('')
    setSearching(true)
    try {
      setData(await bookingApi('lookup', method === 'code'
        // From the header pop-up the phone/email used travels along and must match the booking
        ? { code: form.code, ...(linkContact && form.code === linkCode ? { contact: linkContact } : {}) }
        : { phone: form.phone, lastName: form.lastName }))
    } catch (err) {
      setError(err.message)
      setData(null)
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    if (!linkCode || autoLooked.current) return
    autoLooked.current = true
    search()
  }, [linkCode]) // eslint-disable-line react-hooks/exhaustive-deps

  function replaceUpcoming(token, next) {
    setData(d => ({ ...d, upcoming: next ? d.upcoming.map(u => (u.token === token ? next : u)) : d.upcoming.filter(u => u.token !== token) }))
  }

  return (
    <BookShell salonName={salon?.salonName} brand={salon?.brand} gtmId={salon?.tracking?.gtmId} title="Manage booking">
      {!data && (<>
        <form onSubmit={search} className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-1 bg-gray-100 rounded-xl p-1" role="tablist">
            {[['code', 'Booking ID'], ['phone', 'Phone & last name']].map(([m, label]) => (
              <button key={m} type="button" role="tab" aria-selected={method === m}
                onClick={() => { setMethod(m); setError('') }}
                className={`rounded-lg py-2 text-sm font-semibold ${method === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
                {label}
              </button>
            ))}
          </div>

          {method === 'code' ? (
            <>
              <p className="text-sm text-gray-600">Enter the 8-character booking ID shown when you booked.</p>
              <input required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12}
                placeholder="e.g. K7QM4XPA" value={form.code}
                onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) }))}
                className={`${INPUT} font-mono tracking-[0.2em] uppercase`} />
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600">Enter the phone number and last name you booked with.</p>
              <PhoneField required placeholder="Mobile number" value={form.phone}
                onChange={v => setForm(f => ({ ...f, phone: v }))} className={INPUT} />
              <input required autoComplete="family-name" placeholder="Last name" value={form.lastName}
                onChange={e => setForm(f => ({ ...f, lastName: nameCase(e.target.value) }))} className={INPUT} />
            </>
          )}
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <button type="submit" disabled={searching}
            className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
            {searching ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Find my booking
          </button>
          <Link to="/book" className="text-sm text-center text-gray-500 hover:text-pink-600 mt-1">← Book a new appointment</Link>
        </form>

        {!getSession() && (
          <div className="mt-3 bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
            <div>
              <h2 className="font-semibold text-gray-900">Have an online account?</h2>
              <p className="text-sm text-gray-600">Log in to see all your bookings, past visits and rewards in one place.</p>
            </div>
            {salon?.googleEnabled && <GoogleButton />}
            <Link to="/book/account" className="w-full rounded-xl border border-gray-300 bg-white py-3 text-sm font-semibold text-gray-900 text-center hover:bg-gray-50">Log in with email</Link>
          </div>
        )}
      </>)}

      {data && (
        <div className="flex flex-col gap-5">
          {notice && <p className="text-sm text-green-800 bg-green-50 rounded-xl px-3 py-2">{notice}</p>}

          <section>
            <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2">Upcoming</h2>
            {data.upcoming.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-sm text-gray-500">
                No upcoming appointments. <Link to="/book" className="text-pink-600 font-semibold hover:underline">Book now</Link>
              </div>
            )}
            <div className="flex flex-col gap-3">
              {data.upcoming.map(b => (
                <UpcomingCard
                  key={b.token}
                  booking={b}
                  cutoffHours={data.cutoffHours}
                  salon={salon}
                  rescheduling={rescheduling === b.token}
                  onStartReschedule={() => { setRescheduling(b.token); setNotice('') }}
                  onCancelReschedule={() => setRescheduling(null)}
                  onRescheduled={next => { replaceUpcoming(b.token, next); setRescheduling(null); setNotice('Your booking has been moved.') }}
                  onCancelled={() => { replaceUpcoming(b.token, null); setNotice('Your booking has been cancelled.') }}
                />
              ))}
            </div>
          </section>

          {data.canCreateAccount && data.accountToken && !getSession() && (
            <CreateAccountForm token={data.accountToken} code={form.code} salonName={salon?.salonName}
              intro="Create an account to see your past visits and manage bookings without looking them up each time. Your login is the email you booked with." />
          )}

          {data.past.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5"><History size={14} /> Past visits</h2>
              <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
                {data.past.map((p, i) => (
                  <div key={i} className="px-4 py-3">
                    <p className="text-sm font-medium text-gray-900">{formatDateLabel(p.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {p.guests.flatMap(g => g.services.map(s => `${s.name} (${s.tech})`)).join(', ')}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="flex justify-between text-sm">
            <button onClick={() => { setData(null); setRescheduling(null) }} className="text-gray-500 hover:text-gray-800">Look up a different booking</button>
            <Link to="/book" className="text-pink-600 font-semibold hover:underline">Book again</Link>
          </div>
        </div>
      )}
    </BookShell>
  )
}

/**
 * Inside the cancel cutoff the client can't change the booking online, but can
 * send a request; the front desk sees it in the bell and calls them back.
 */
export function ChangeRequest({ booking, cutoffHours, needsCode = false }) {
  const [sent, setSent] = useState(booking.changeRequest) // { message, at } | null
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canRequest = ['pending', 'booked'].includes(booking.status)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const res = await bookingApi('request-change', { token: booking.token, message })
      setSent(res.changeRequest); setOpen(false); setMessage('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (sent && !open) {
    return (
      <div className="mt-4 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm">
        <p className="font-semibold text-amber-900 flex items-center gap-1.5"><PhoneCall size={15} /> Change requested</p>
        <p className="text-amber-900 mt-1">“{sent.message}”</p>
        <p className="text-amber-800 text-xs mt-2">
          The salon will call you to confirm. Your booking stays as it is until they do.
        </p>
        {canRequest && (
          <button onClick={() => { setMessage(sent.message); setOpen(true) }} className="text-xs font-semibold text-amber-900 underline mt-2">
            Edit request
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="mt-3">
      <p className="text-xs text-gray-500">
        {needsCode
          ? 'To cancel or reschedule online, look up this booking with its booking ID (shown when you booked), or log in to My Appointments.'
          : `Changes can only be made online up to ${cutoffHours} hours before.`}
        {canRequest ? ' You can also send the salon a request and they will call you to confirm.' : ' Please call the salon.'}
      </p>
      {canRequest && !open && (
        <button onClick={() => setOpen(true)}
          className="w-full mt-3 border border-gray-300 rounded-xl py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50 flex items-center justify-center gap-2">
          <MessageSquare size={16} /> Request a change
        </button>
      )}
      {open && (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
          <label className="text-sm font-medium text-gray-800" htmlFor={`req-${booking.token}`}>What would you like to change?</label>
          <textarea id={`req-${booking.token}`} required minLength={3} maxLength={500} rows={3} value={message}
            onChange={e => setMessage(e.target.value)}
            placeholder="e.g. Could I come at 3pm instead? / Please add a pedicure / I need to cancel"
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500" />
          <p className="text-xs text-gray-400 text-right">{message.length}/500</p>
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setError('') }} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Back</button>
            <button type="submit" disabled={busy || message.trim().length < 3}
              className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export function UpcomingCard({ booking, cutoffHours, salon, rescheduling, onStartReschedule, onCancelReschedule, onRescheduled, onCancelled }) {
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [slot, setSlot] = useState(null)
  const [refresh, setRefresh] = useState(0)

  async function cancel() {
    setBusy(true); setError('')
    try { await bookingApi('cancel', { token: booking.token, code: booking.code }); onCancelled() } catch (err) { setError(err.message); setBusy(false) }
  }

  async function reschedule() {
    setBusy(true); setError('')
    try {
      const next = await bookingApi('reschedule', { token: booking.token, code: booking.code, date: slot.date, start: slot.start })
      onRescheduled(next)
    } catch (err) {
      setError(err.message)
      if (err.code === 'TAKEN') { setSlot(null); setRefresh(k => k + 1) }
      setBusy(false)
    }
  }

  return (
    <BookingSummary summary={booking}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${booking.status === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>
          {booking.status === 'pending' ? 'Waiting for salon to confirm' : 'Confirmed'}
        </span>
        {countdownText(booking.date) && <span className="text-xs font-semibold rounded-full px-2.5 py-1 bg-pink-50 text-pink-800">{countdownText(booking.date)}</span>}
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mt-3">{error}</p>}

      {(!booking.canChange || !booking.code) && (
        <ChangeRequest booking={booking} cutoffHours={cutoffHours} needsCode={booking.canChange && !booking.code} />
      )}

      {(booking.canChange || booking.canCancel) && booking.code && !rescheduling && !confirmCancel && (
        <div className="flex gap-2 mt-4">
          {booking.canChange && <button onClick={onStartReschedule} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50">Reschedule</button>}
          <button onClick={() => setConfirmCancel(true)} className="flex-1 border border-red-200 rounded-xl py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50">Cancel</button>
        </div>
      )}

      {confirmCancel && (
        <div className="mt-4 bg-red-50 rounded-xl p-3">
          <p className="text-sm font-medium text-red-800 flex items-center gap-1.5"><CalendarX size={16} /> Cancel this appointment?</p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => setConfirmCancel(false)} className="flex-1 bg-white border border-gray-300 rounded-xl py-2 text-sm font-medium text-gray-700">Keep it</button>
            <button onClick={cancel} disabled={busy} className="flex-1 bg-red-600 text-white rounded-xl py-2 text-sm font-semibold hover:bg-red-700 disabled:opacity-60">
              {busy ? 'Cancelling…' : 'Yes, cancel'}
            </button>
          </div>
        </div>
      )}

      {rescheduling && salon?.today && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="font-semibold text-gray-900 mb-3">Pick a new time</p>
          <DateTimePicker
            today={salon.today}
            lastDate={salon.lastDate}
            refreshKey={refresh}
            selected={slot}
            onSelect={setSlot}
            fetchSlots={(from, days) => bookingApi('reschedule-availability', { token: booking.token, code: booking.code, from, days })}
          />
          <div className="flex gap-2 mt-4">
            <button onClick={onCancelReschedule} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Back</button>
            <button onClick={reschedule} disabled={!slot || busy}
              className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
              {busy ? 'Saving…' : 'Confirm new time'}
            </button>
          </div>
          {salon.waitlist && (
            <div className="mt-4"><WaitlistCard replace={{ token: booking.token, code: booking.code }} today={salon.today} lastDate={salon.lastDate} minutes={salon.waitlistMinutes} /></div>
          )}
        </div>
      )}
      {rescheduling && !salon?.today && (
        <p className="text-sm text-gray-500 mt-3">Online changes aren't available right now. Please call the salon.</p>
      )}
    </BookingSummary>
  )
}
