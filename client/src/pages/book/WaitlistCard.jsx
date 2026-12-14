import { useState } from 'react'
import { BellRing, Check, Loader2 } from 'lucide-react'
import PhoneField from '../../components/PhoneField.jsx'
import { bookingApi } from './bookingApi.js'
import { addDays, formatDateLabel } from '../../utils/schedule.mjs'
import { emailCase, nameCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
const TIMES = [
  { id: 'any', label: 'Any time', startMin: 0, endMin: 1440 },
  { id: 'morning', label: 'Morning', startMin: 0, endMin: 720 },
  { id: 'afternoon', label: 'Afternoon', startMin: 720, endMin: 1020 },
  { id: 'evening', label: 'Evening', startMin: 1020, endMin: 1440 },
]

/**
 * "Notify me if a time opens" (solo bookings). Sends the same services the client picked, the dates / weekdays /
 * time of day they can do, and their contact details to POST /api/booking waitlist-join (owner switch, default off).
 * `replace` = { token, code } when the client already has a later booking that should move to the earlier time.
 */
/** The same explanation is shown before joining and again after, so nobody is surprised by the email. */
function HowItWorks({ minutes, replace }) {
  return (
    <div className="bg-pink-50/60 border border-pink-100 rounded-xl p-3 text-xs text-gray-700">
      <p className="font-semibold text-gray-900 mb-1">How the waitlist works</p>
      <ol className="list-decimal pl-4 flex flex-col gap-1">
        <li>We keep an eye out for cancellations that match the dates, days and time of day you choose.</li>
        <li>When one opens, we email you a <strong>Take this time</strong> button. The offer lasts {minutes || 30} minutes.</li>
        <li>A few people may get the same email. <strong>The first person to press the button gets the time.</strong> If it's already gone, you stay on the waitlist and we'll email you when another one opens.</li>
        {replace && <li>You keep your current booking until then. If you take the earlier time, your booking moves to it (same booking ID).</li>}
        <li>It's all by email, so please watch your inbox (and spam folder). You can leave the waitlist any time using the link in the email.</li>
      </ol>
    </div>
  )
}

export default function WaitlistCard({ guests = null, customer: known = null, today, lastDate, replace = null, minutes = 30 }) {
  const [open, setOpen] = useState(false)
  const first = addDays(today, 1) > lastDate ? today : addDays(today, 1)
  const [from, setFrom] = useState(first)
  const [to, setTo] = useState([addDays(first, 13), lastDate].sort()[0])
  const [days, setDays] = useState([])
  const [time, setTime] = useState('any')
  const [c, setC] = useState({ firstName: known?.firstName ?? '', lastName: known?.lastName ?? '', phone: known?.phone ?? '', email: known?.email ?? '' })
  const [honey, setHoney] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    const t = TIMES.find(x => x.id === time)
    try {
      await bookingApi('waitlist-join', {
        dateFrom: from, dateTo: to, days, startMin: t.startMin, endMin: t.endMin, website: honey,
        // An existing booking is moved to the earlier time: the server takes the services and contact details from it
        ...(replace ? { replaceToken: replace.token, replaceCode: replace.code } : { guests, customer: c }),
      })
      setDone(true)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  if (done) {
    return (
      <div className="bg-green-50 border border-green-200 rounded-2xl p-4 text-sm text-green-900 flex gap-2">
        <Check size={18} className="shrink-0 mt-0.5" />
        <div className="flex flex-col gap-2">
          <p><strong>You're on the waitlist.</strong> We've emailed you a copy.</p>
          <HowItWorks minutes={minutes} replace={replace} />
        </div>
      </div>
    )
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full text-left bg-white rounded-2xl border border-gray-200 p-4 flex items-center gap-3 hover:border-pink-300">
        <BellRing size={20} className="text-pink-600 shrink-0" />
        <span className="text-sm"><span className="font-semibold text-gray-900 block">Can't find a time that works?</span><span className="text-gray-600">Notify me if one opens up</span></span>
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col gap-3">
      <p className="font-semibold text-gray-900 flex items-center gap-2"><BellRing size={18} className="text-pink-600" /> Notify me if a time opens</p>
      <HowItWorks minutes={minutes} replace={replace} />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-gray-600">From
          <input type="date" required min={today} max={lastDate} value={from} onChange={e => setFrom(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
        <label className="text-xs text-gray-600">To
          <input type="date" required min={from} max={lastDate} value={to} onChange={e => setTo(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
      </div>
      <div>
        <p className="text-xs text-gray-600 mb-1">Days you can come <span className="text-gray-400">(none picked = any day)</span></p>
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map(([n, l]) => (
            <button key={n} type="button" onClick={() => setDays(ds => (ds.includes(n) ? ds.filter(x => x !== n) : [...ds, n]))}
              className={`px-3 py-1.5 rounded-full border text-sm ${days.includes(n) ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{l}</button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-xs text-gray-600 mb-1">Time of day</p>
        <div className="flex flex-wrap gap-1.5">
          {TIMES.map(x => (
            <button key={x.id} type="button" onClick={() => setTime(x.id)}
              className={`px-3 py-1.5 rounded-full border text-sm ${time === x.id ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{x.label}</button>
          ))}
        </div>
      </div>
      {!replace && <>
      <div className="grid grid-cols-2 gap-2">
        <input required autoComplete="given-name" placeholder="First name" value={c.firstName} onChange={e => setC(v => ({ ...v, firstName: nameCase(e.target.value) }))} className={INPUT} />
        <input required autoComplete="family-name" placeholder="Last name" value={c.lastName} onChange={e => setC(v => ({ ...v, lastName: nameCase(e.target.value) }))} className={INPUT} />
      </div>
      <PhoneField required placeholder="Mobile number" value={c.phone} onChange={v => setC(x => ({ ...x, phone: v }))} className={`${INPUT} flex`} />
      <input required type="email" autoComplete="email" placeholder="Email (we send the offer here)" value={c.email} onChange={e => setC(v => ({ ...v, email: emailCase(e.target.value) }))} className={INPUT} />
      </>}
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={honey} onChange={e => setHoney(e.target.value)} className="absolute -left-[9999px] w-px h-px opacity-0" name="website" />
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="flex-1 bg-pink-600 text-white py-2.5 rounded-full font-semibold hover:bg-pink-700 disabled:opacity-60 inline-flex items-center justify-center gap-2">
          {busy && <Loader2 size={16} className="animate-spin" />} Join the waitlist
        </button>
        <button type="button" onClick={() => setOpen(false)} className="px-4 text-sm text-gray-500 hover:underline">Cancel</button>
      </div>
      <p className="text-[11px] text-gray-400">{formatDateLabel(from, { month: 'short', day: 'numeric' })} to {formatDateLabel(to, { month: 'short', day: 'numeric' })}</p>
    </form>
  )
}
