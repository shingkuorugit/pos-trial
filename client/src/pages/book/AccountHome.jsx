import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gift, Loader2, CalendarPlus, Clock, MapPin, CalendarX, ChevronDown } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes, salonToUtc } from '../../utils/schedule.mjs'
import { buildIcs } from '../../utils/icsFile.mjs'
import DateTimePicker from './DateTimePicker.jsx'
import { ChangeRequest } from './ManageBooking.jsx'
import { BookingSummary } from './BookingPage.jsx'
import { lastRebookable, visitToItems, visitTech, rebookLink, sinceText, firstOpenings } from '../../utils/rebook.mjs'
import { bookingApi } from './bookingApi.js'
import TechAvatar from './TechAvatar.jsx'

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
export function RewardsCard({ loyalty, salonName }) {
  const [how, setHow] = useState(false)
  if (!loyalty) return null
  const { credits, value, spend, goal = 0 } = loyalty
  const left = Math.max(0, goal - credits)
  return (
    <div className={`${CARD} p-5`}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold text-gray-900"><Gift size={18} className="text-pink-700" /> {salonName ? `${salonName} Rewards` : 'Rewards'}</p>
        <button type="button" onClick={() => setHow(h => !h)} className="text-sm text-pink-700 underline">{how ? 'Close' : 'How it works'}</button>
      </div>
      <p className="mt-3"><span className="text-4xl font-bold text-gray-900">{credits}</span> <span className="text-gray-500">credit{credits === 1 ? '' : 's'}</span></p>
      {goal > 0 ? (
        <>
          {/* Progress to the owner's reward goal (Admin -> Loyalty -> Reward goal); credits can still be used any time */}
          <div className="mt-3 h-2.5 rounded-full bg-pink-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(credits, goal)}>
            <div className="h-full rounded-full bg-pink-700 transition-all" style={{ width: `${Math.max(credits > 0 ? 4 : 0, Math.min(100, (credits / goal) * 100))}%` }} />
          </div>
          <p className="text-sm text-gray-700 mt-2">
            {left === 0
              ? <>Goal reached{value > 0 ? <>: <strong>{fmt(credits * value)} off</strong></> : ''}. Just ask at checkout.</>
              : <><strong>{left} more credit{left === 1 ? '' : 's'}</strong>{value > 0 ? ` to ${fmt(goal * value)} off` : ' to your goal'}{spend > 0 ? ` (about $${(left * spend).toFixed(0)} more in services)` : ''}.</>}
          </p>
        </>
      ) : value > 0 && (
        <p className="text-sm text-gray-700 mt-1">
          {credits > 0 ? <>Worth <strong>{fmt(credits * value)} off</strong>. Just ask at checkout.</> : `Each credit is worth ${fmt(value)} off a visit.`}
        </p>
      )}
      {how && (
        <p className="text-sm text-gray-600 bg-gray-50 rounded-xl px-3 py-2.5 mt-3">
          {spend > 0 ? `You earn 1 credit for every $${spend.toFixed(0)} you spend on services. ` : 'The salon adds credits to your account. '}
          {value > 0 ? `Each credit takes ${fmt(value)} off a visit; tell us at checkout when you'd like to use them` : 'Ask at checkout to use them'}
          {goal > 0 ? ', any time. You don\'t have to wait for the goal.' : '.'}
        </p>
      )}
    </div>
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

/** One row per guest: their services joined with "+", and who is doing them. */
function visitRows(booking) {
  return (booking.guests ?? []).map(g => {
    const techs = [...new Set(g.services.map(x => x.tech).filter(Boolean))]
    return { key: g.index, guest: booking.guests.length > 1 ? g.name : null, title: g.services.map(x => x.name).join(' + '), techs }
  })
}

function downloadIcs(booking, salon) {
  const rows = visitRows(booking)
  const what = rows.map(r => r.title).join(', ')
  const who = [...new Set(rows.flatMap(r => r.techs))].filter(x => x !== 'Any professional')
  const text = buildIcs({
    uid: `${booking.code || booking.token}@booking`,
    title: `${what}${who.length ? ` with ${who.join(', ')}` : ''}${salon?.salonName ? ` — ${salon.salonName}` : ''}`,
    start: salonToUtc(booking.date, booking.start),
    end: salonToUtc(booking.date, booking.end),
    location: [salon?.salonName, salon?.address].filter(Boolean).join(', '),
    description: booking.code ? `Booking ID: ${booking.code}` : '',
  })
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `appointment-${booking.date}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * The client's next booking, big: date, time + length, services with their tech,
 * then Add to calendar / Reschedule / Directions and "Need to cancel?".
 * Reschedule and cancel work like Manage booking (booking ID needed; inside the
 * cutoff they become a change request to the salon).
 */
export function NextVisitCard({ booking, salon, cutoffHours, onRescheduled, onCancelled }) {
  const [mode, setMode] = useState(null) // 'reschedule' | 'cancel' | 'request' | null
  const [details, setDetails] = useState(false) // full booking summary (booking ID, times, prices)
  const [slot, setSlot] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const techByName = new Map((salon?.techs ?? []).map(t => [t.name, t]))
  const canReschedule = booking.canChange && booking.code && salon?.today
  const canCancel = booking.canCancel && booking.code
  const minutes = (booking.end ?? booking.start) - booking.start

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

  const btn = 'flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-white px-2 py-3 text-sm font-semibold text-pink-800 hover:bg-pink-50 text-center leading-tight'
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl bg-pink-800 text-white p-5">
        {/* Tapping the top of the card opens the full details (same as Manage booking) */}
        <button type="button" onClick={() => setDetails(d => !d)} aria-expanded={details} className="block w-full text-left">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-pink-100">Your next visit</p>
          <span className="flex items-center gap-2">
            {booking.status === 'pending' && <span className="text-[11px] font-semibold rounded-full bg-amber-100 text-amber-900 px-2.5 py-1">Waiting for the salon to confirm</span>}
            <span className="flex items-center gap-0.5 text-xs font-semibold text-pink-100">{details ? 'Hide' : 'Details'} <ChevronDown size={14} className={`transition-transform ${details ? 'rotate-180' : ''}`} /></span>
          </span>
        </div>
        <h2 className="book-heading text-3xl font-semibold mt-3">{formatDateLabel(booking.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h2>
        <p className="text-lg font-semibold mt-1">{formatMinutes(booking.start)}{minutes > 0 ? ` · ${minutes} min` : ''}</p>

        <div className="mt-4 flex flex-col gap-2">
          {visitRows(booking).map(r => {
            const tech = r.techs.length === 1 ? techByName.get(r.techs[0]) : null
            return (
              <div key={r.key} className="flex items-center gap-3 rounded-2xl bg-white/15 px-3 py-3">
                {tech
                  ? <TechAvatar name={tech.name} photoUrl={tech.photoUrl} color={tech.color} size="w-11 h-11 text-base" />
                  : <span className="w-11 h-11 rounded-full bg-white/25 flex items-center justify-center text-base font-semibold shrink-0">{(r.techs[0] ?? '?').slice(0, 1)}</span>}
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{r.guest ? `${r.guest}: ` : ''}{r.title}</p>
                  {r.techs.length > 0 && <p className="text-sm text-pink-100">with {r.techs.join(', ')}</p>}
                </div>
              </div>
            )
          })}
        </div>
        </button>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button type="button" onClick={() => downloadIcs(booking, salon)} className={btn}><CalendarPlus size={20} /> Add to calendar</button>
          <button type="button" onClick={() => { setError(''); setMode(m => (m === (canReschedule ? 'reschedule' : 'request') ? null : canReschedule ? 'reschedule' : 'request')) }} className={btn}><Clock size={20} /> Reschedule</button>
          {salon?.directionsUrl
            ? <a href={salon.directionsUrl} target="_blank" rel="noopener noreferrer" className={btn}><MapPin size={20} /> Directions</a>
            : <span className={`${btn} opacity-50`} title="The salon hasn't added its address yet"><MapPin size={20} /> Directions</span>}
        </div>
        <button type="button" onClick={() => { setError(''); setMode(m => (m === 'cancel' || m === 'request' ? null : canCancel ? 'cancel' : 'request')) }}
          className="mt-4 block mx-auto text-sm text-pink-100 underline hover:text-white">Need to cancel?</button>
      </div>

      {details && <BookingSummary summary={booking} />}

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
