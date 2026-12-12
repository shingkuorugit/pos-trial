import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, CalendarPlus, Clock, MapPin, CalendarX, ChevronDown } from 'lucide-react'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { downloadIcs } from './visitParts.js'
import DateTimePicker from './DateTimePicker.jsx'
import { ChangeRequest } from './ManageBooking.jsx'
import { fmt } from '../../utils/calculations.js'
import { lastRebookable, visitToItems, visitTech, rebookLink, sinceText, firstOpenings } from '../../utils/rebook.mjs'
import { bookingApi } from './bookingApi.js'
import PointsCard from './PointsCard.jsx'
import { creditsFor, pendingCredits } from '../../utils/pointsBar.mjs'

// Cards for the signed-in client's home (My Appointments). `salon` = booking API config
// (online menu + techs), `data` = account-me.

const CARD = 'bg-white rounded-2xl border border-gray-200'
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.12em]'

const lineFor = (items, techId) => items.flatMap(it => [
  { serviceId: it.mainId, techId, asAddon: false },
  ...it.addonIds.map(id => ({ serviceId: id, techId, asAddon: true })),
])

/** "Time for a refresh?" — the last visit, the tech's next openings, one tap to book it again. */
export function RefreshCard({ data, salon }) {
  const pick = salon?.enabled ? lastRebookable(data.history, salon.services, salon.techs) : null
  const [openings, setOpenings] = useState(null)
  const key = pick ? JSON.stringify([pick.items, pick.techId]) : ''

  useEffect(() => {
    if (!pick) return
    let alive = true
    bookingApi('availability', { guests: [{ name: '', lines: lineFor(pick.items, pick.techId) }], from: salon.today, days: 14, maxStay: 0 })
      .then(res => { if (alive) setOpenings(firstOpenings(res.slots, 3)) })
      .catch(() => { if (alive) setOpenings([]) })
    return () => { alive = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!pick) return null
  const tech = salon.techs.find(t => t.id === pick.techId)
  const serviceName = salon.services.find(s => s.id === pick.items[0].mainId)?.name ?? 'last visit'
  return (
    <div className={`${CARD} border-pink-700! border-2 p-5`}>
      <p className={`${EYEBROW} text-pink-700`}>Time for a refresh?</p>
      <h2 className="book-heading text-2xl font-semibold text-gray-900 mt-2 leading-snug">
        It's been {sinceText(pick.visit.date, salon.today)} since your {serviceName.toLowerCase()}{tech ? ` with ${tech.name}` : ''}.
      </h2>
      <p className="text-sm text-gray-500 mt-3 mb-2">{tech ? `${tech.name}'s next openings` : 'Next openings'}</p>
      {openings === null ? (
        <p className="flex items-center gap-2 text-sm text-gray-400 py-2"><Loader2 size={14} className="animate-spin" /> Finding times…</p>
      ) : openings.length === 0 ? (
        <p className="text-sm text-gray-500 py-1">No openings in the next two weeks. Try another day or professional.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {openings.map(o => (
            <Link key={`${o.date}-${o.start}`} to={rebookLink({ items: pick.items, techId: pick.techId, date: o.date, start: o.start })}
              className="rounded-full border border-pink-200 bg-pink-50/60 px-4 py-2 text-sm text-gray-900 hover:border-pink-400">
              {formatDateLabel(o.date, { weekday: 'short' })} {formatMinutes(o.start)}
            </Link>
          ))}
        </div>
      )}
      <Link to={rebookLink({ items: pick.items, techId: pick.techId })}
        className="mt-4 w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 flex items-center justify-center">
        Book again{tech ? ` with ${tech.name}` : ''}
      </Link>
      <Link to="/book" className="mt-3 block text-center text-sm font-medium text-pink-700 underline">Book something else</Link>
    </div>
  )
}

/** First visit: big call to action instead of the refresh card. */
export function WelcomeCard({ loyalty }) {
  const earn = loyalty && loyalty.spend > 0
  return (
    <div className="rounded-2xl bg-pink-700 text-white p-5">
      <p className={`${EYEBROW} text-pink-100`}>Welcome</p>
      <h2 className="book-heading text-2xl font-semibold mt-2 leading-snug">Book your first visit.</h2>
      <p className="text-sm text-pink-100 mt-2">
        {earn ? `Every $${loyalty.spend.toFixed(0)} you spend earns a rewards credit, so this is where your rewards start.` : 'Pick a service and a time that suits you. It only takes a minute.'}
      </p>
      <Link to="/book" className="mt-4 w-full bg-white text-pink-700 rounded-xl py-3 font-semibold hover:bg-pink-50 flex items-center justify-center">
        Book your first visit
      </Link>
    </div>
  )
}

/** Loyalty credits (only while the salon's loyalty program is on — account-me sends null otherwise). */
export function RewardsCard({ loyalty, upcoming = [], salonName }) {
  if (!loyalty) return null
  const { credits, value, spend, goal = 0 } = loyalty
  const earning = (upcoming ?? []).filter(u => creditsFor(u.subtotal, spend) > 0)
  const when = earning.length > 1 ? `your next ${earning.length} visits`
    : earning[0]?.date ? `your ${formatDateLabel(earning[0].date, { month: 'short', day: 'numeric' })} visit` : 'your next visit'
  return (
    <PointsCard earned={credits} pending={pendingCredits(earning, spend)} goal={goal} value={value} spend={spend}
      when={when} title={salonName ? `${salonName} Rewards` : 'Your credits'} />
  )
}

/** Last few visits with a Rebook button each; "See all" shows the full history. */
export function RecentVisits({ data, salon }) {
  const [all, setAll] = useState(false)
  if (data.historyLocked) {
    return <div className={`${CARD} p-5 text-center text-sm text-gray-500`}>Verify your email above to see your past visits.</div>
  }
  if (!data.history.length) return null
  const list = all ? data.history : data.history.slice(0, 3)
  return (
    <div className={`${CARD} px-5 pt-4 pb-1`}>
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-100">
        <p className="font-semibold text-gray-900">Recent visits</p>
        {data.history.length > 3 && (
          <button type="button" onClick={() => setAll(a => !a)} className="text-sm text-pink-700 underline">{all ? 'Show less' : 'See all'}</button>
        )}
      </div>
      <div className="divide-y divide-gray-100">
        {list.map((v, i) => {
          const items = salon?.enabled ? visitToItems(v.services, salon.services) : []
          const techId = items.length ? visitTech(v.services, items, salon.techs) : null
          const techs = [...new Set(v.services.map(s => s.tech).filter(Boolean))].join(', ')
          return (
            <div key={i} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900 truncate">{v.services.map(s => s.name).join(', ')}</p>
                <p className="text-sm text-gray-500">{[techs, formatDateLabel(v.date, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ')}</p>
              </div>
              {items.length > 0 && (
                <Link to={rebookLink({ items, techId })} className="shrink-0 rounded-xl border border-pink-200 bg-pink-50/60 px-4 py-2.5 text-sm font-semibold text-pink-700 hover:border-pink-400">Rebook</Link>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * The client's next booking, big: date, time + length, services with their tech,
 * then Add to calendar / Reschedule / Directions and "Need to cancel?".
 * Reschedule and cancel work like Manage booking (booking ID needed; inside the
 * cutoff they become a change request to the salon).
 */
export function NextVisitCard({ booking, salon, cutoffHours, onRescheduled, onCancelled }) {
  const [mode, setMode] = useState(null) // 'reschedule' | 'cancel' | 'request' | null
  const [details, setDetails] = useState(true) // full booking summary, open by default (booking ID, times, prices)
  const [slot, setSlot] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canReschedule = booking.canChange && booking.code && salon?.today
  const canCancel = booking.canCancel && booking.code

  async function cancel() {
    setBusy(true); setError('')
    try { await bookingApi('cancel', { token: booking.token, code: booking.code }); onCancelled() } catch (err) { setError(err.message); setBusy(false) }
  }
  async function reschedule() {
    setBusy(true); setError('')
    try {
      const next = await bookingApi('reschedule', { token: booking.token, code: booking.code, date: slot.date, start: slot.start })
      setMode(null); setSlot(null); setBusy(false)
      onRescheduled(next)
    } catch (err) {
      setError(err.message)
      if (err.code === 'TAKEN') { setSlot(null); setRefresh(k => k + 1) }
      setBusy(false)
    }
  }

  const guests = booking.guests ?? []
  const minutes = (booking.end ?? booking.start) - booking.start
  const varies = guests.some(g => g.services.some(x => !(x.price > 0)))
  const money = (n, v) => (!v ? fmt(n) : n > 0 ? `${fmt(n)} + TBD` : 'TBD')
  const taxRate = booking.taxRate ?? 0
  const subtotal = booking.subtotal ?? booking.total
  const pickMode = () => { setError(''); setMode(m => (m === (canReschedule ? 'reschedule' : 'request') ? null : canReschedule ? 'reschedule' : 'request')) }
  const actionBtn = 'flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-sm font-semibold text-center leading-tight'
  return (
    <div className="flex flex-col gap-3">
      {/* One card: brand-colour header (tap to hide / show the schedule) + the details and buttons below it */}
      <div className="rounded-2xl overflow-hidden border border-gray-200 bg-white">
        <button type="button" onClick={() => setDetails(d => !d)} aria-expanded={details} className="block w-full text-left bg-pink-800 text-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-pink-100">Your next visit</p>
            <span className="flex items-center gap-2">
              {booking.status === 'pending' && <span className="text-[11px] font-semibold rounded-full bg-amber-100 text-amber-900 px-2.5 py-1">Waiting for the salon to confirm</span>}
              <span className="flex items-center gap-0.5 text-xs font-semibold text-pink-100">{details ? 'Hide' : 'Details'} <ChevronDown size={14} className={`transition-transform ${details ? 'rotate-180' : ''}`} /></span>
            </span>
          </div>
          <h2 className="book-heading text-3xl font-semibold mt-3">{formatDateLabel(booking.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h2>
          <p className="text-lg font-semibold mt-1">
            {formatMinutes(booking.start)}{minutes > 0 ? ` · ${minutes} min` : ''}{guests.length > 1 ? ` · ${guests.length} guests` : ''}
          </p>
        </button>

        <div className="p-5">
          {details && (
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="text-lg font-semibold text-gray-900">Your schedule</p>
                {minutes > 0 && <span className="rounded-full bg-pink-50 px-3 py-1 text-sm font-semibold text-gray-700">{minutes} min visit</span>}
              </div>
              {guests.map((g, gi) => {
                const first = g.services[0]
                const dur = (g.services[g.services.length - 1]?.end ?? first?.start) - (first?.start ?? 0)
                const techs = [...new Set(g.services.map(s => s.tech).filter(Boolean))]
                return (
                  <div key={g.index} className={`mt-4 ${gi > 0 ? 'pt-4 border-t border-gray-100' : ''}`}>
                    {guests.length > 1 && <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2">{g.name}</p>}
                    <div className="flex gap-4">
                      <div className="w-20 shrink-0">
                        <p className="font-semibold text-gray-900">{formatMinutes(first.start)}</p>
                        {dur > 0 && <p className="text-sm text-gray-500">{dur} min</p>}
                      </div>
                      <div className="flex-1 min-w-0">
                        {g.services.map((s, i) => (
                          <div key={i} className="flex justify-between gap-3 text-gray-900">
                            <span>{s.name}</span>
                            <span className="whitespace-nowrap">{s.price > 0 ? fmt(s.price) : 'TBD'}</span>
                          </div>
                        ))}
                        {techs.length > 0 && <p className="text-sm text-gray-500 mt-0.5">with {techs.map(x => (x === 'Any professional' ? 'Any professional' : x)).join(', ')}</p>}
                      </div>
                    </div>
                  </div>
                )
              })}
              <div className="mt-4 pt-4 border-t border-gray-100">
                <div className="flex justify-between text-lg font-bold text-gray-900"><span>Total</span><span>{money(booking.total, varies)}</span></div>
                <p className="text-sm text-gray-500">
                  {taxRate > 0 ? `${money(subtotal, varies)} + ${varies && !(booking.taxAmount > 0) ? 'TBD' : fmt(booking.taxAmount ?? 0)} tax · ` : ''}paid at the salon
                </p>
              </div>
            </>
          )}

          <div className={`${details ? 'mt-4' : ''} grid grid-cols-3 gap-2`}>
            <button type="button" onClick={pickMode} className={`${actionBtn} border-pink-800 bg-pink-800 text-white`}><Clock size={20} /> Reschedule</button>
            <button type="button" onClick={() => downloadIcs(booking, salon)} className={`${actionBtn} border-gray-200 bg-white text-pink-800 hover:bg-pink-50`}><CalendarPlus size={20} /> Add to calendar</button>
            {salon?.directionsUrl
              ? <a href={salon.directionsUrl} target="_blank" rel="noopener noreferrer" className={`${actionBtn} border-gray-200 bg-white text-pink-800 hover:bg-pink-50`}><MapPin size={20} /> Directions</a>
              : <span className={`${actionBtn} border-gray-200 bg-white text-pink-800 opacity-50`} title="The salon hasn't added its address yet"><MapPin size={20} /> Directions</span>}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 text-sm">
            <span className="text-gray-600">{booking.code && <>Booking ID <span className="font-mono font-bold text-gray-900 tracking-wider select-all">{booking.code}</span></>}</span>
            <button type="button" onClick={() => { setError(''); setMode(m => (m === 'cancel' || m === 'request' ? null : canCancel ? 'cancel' : 'request')) }}
              className="text-gray-700 underline hover:text-gray-900">Need to cancel?</button>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}

      {mode === 'cancel' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <p className="text-sm font-medium text-red-800 flex items-center gap-1.5"><CalendarX size={16} /> Cancel this appointment?</p>
          <div className="flex gap-2 mt-3">
            <button type="button" onClick={() => setMode(null)} className="flex-1 bg-white border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Keep it</button>
            <button type="button" onClick={cancel} disabled={busy} className="flex-1 bg-red-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-red-700 disabled:opacity-60">
              {busy ? 'Cancelling…' : 'Yes, cancel'}
            </button>
          </div>
        </div>
      )}

      {mode === 'request' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          <ChangeRequest booking={booking} cutoffHours={cutoffHours} needsCode={booking.canChange && !booking.code} />
        </div>
      )}

      {mode === 'reschedule' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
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
            <button type="button" onClick={() => setMode(null)} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Back</button>
            <button type="button" onClick={reschedule} disabled={!slot || busy}
              className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
              {busy ? 'Saving…' : 'Confirm new time'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
