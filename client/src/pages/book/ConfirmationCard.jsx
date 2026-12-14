import { Link } from 'react-router-dom'
import { useState } from 'react'
import { Check, Copy, CalendarPlus, MapPin, Settings2, Star } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { downloadIcs } from './visitParts.js'

const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')

/**
 * After booking: ONE card for everyone (signed in or not). Brand header (booked / waiting, date, time · length · guests),
 * the schedule per guest, total, Add to calendar / Directions / Manage, and a strip with credits + booking ID.
 * `selfIn` = the booker is one of the guests (else everyone is labelled by name).
 */
export default function ConfirmationCard({ result, config, credits = 0, selfIn = true, copyId = false }) {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(result.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => {})
  const pending = result.status === 'pending'
  const guests = result.guests ?? []
  const minutes = (result.end ?? result.start) - result.start
  const varies = guests.some(g => g.services.some(x => !(x.price > 0)))
  const taxRate = result.taxRate ?? 0
  const subtotal = result.subtotal ?? result.total
  const showWho = guests.length > 1 || !selfIn
  const btn = 'flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-sm font-semibold text-center leading-tight'
  const manage = result.code ? `/book/manage?code=${encodeURIComponent(result.code)}` : '/book/manage'
  return (
    <div className="rounded-3xl overflow-hidden border border-gray-200 bg-white">
      <div className="bg-pink-800 text-white p-5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em]">
          {!pending && <Check size={13} strokeWidth={3} />}{pending ? 'Waiting for the salon to confirm' : "You're booked"}
        </span>
        <h2 className="book-heading text-3xl font-semibold mt-3">{formatDateLabel(result.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h2>
        <p className="text-lg font-semibold mt-1">{formatMinutes(result.start)}{minutes > 0 ? ` · ${minutes} min` : ''}{guests.length > 1 ? ` · ${guests.length} guests` : ''}</p>
      </div>

      <div className="px-5 pt-4 pb-5">
        {guests.map((g, gi) => {
          const first = g.services[0]
          const dur = (g.services[g.services.length - 1]?.end ?? first?.start) - (first?.start ?? 0)
          const techs = [...new Set(g.services.map(s => s.tech).filter(Boolean))]
          return (
            <div key={g.index} className={gi > 0 ? 'mt-4 pt-4 border-t border-gray-100' : ''}>
              {showWho && <p className="text-xs font-semibold text-pink-700 uppercase tracking-[0.12em] mb-2">{selfIn && g.index === 0 ? 'You' : g.name}</p>}
              <div className="flex gap-4">
                <div className="w-20 shrink-0">
                  <p className="font-semibold text-gray-900">{formatMinutes(first.start)}</p>
                  {dur > 0 && <p className="text-sm text-gray-500">{dur} min</p>}
                </div>
                <div className="flex-1 min-w-0">
                  {g.services.map((s, i) => (
                    <div key={i} className="flex justify-between gap-3 text-gray-900"><span>{s.name}</span><span className="whitespace-nowrap">{s.price > 0 ? fmt(s.price) : 'TBD'}</span></div>
                  ))}
                  {techs.length > 0 && <p className="text-sm text-gray-500 mt-0.5">with {techs.join(', ')}</p>}
                </div>
              </div>
            </div>
          )
        })}

        <div className="mt-4 pt-4 border-t border-gray-100">
          {result.promoDiscount > 0 && <p className="text-sm text-green-700 font-medium mb-1">{result.promoName}: −{fmt(result.promoDiscount)}</p>}
          <div className="flex justify-between text-lg font-bold text-gray-900"><span>Total</span><span>{totalText(result.total, varies)}</span></div>
          <p className="text-sm text-gray-500">
            {taxRate > 0 ? `${totalText(subtotal, varies)} + ${varies && !(result.taxAmount > 0) ? 'TBD' : fmt(result.taxAmount ?? 0)} tax · ` : ''}pay at the salon
          </p>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button type="button" onClick={() => downloadIcs(result, config)} className={`${btn} border-pink-800 bg-pink-800 text-white`}><CalendarPlus size={20} /> Add to calendar</button>
          {config.directionsUrl
            ? <a href={config.directionsUrl} target="_blank" rel="noopener noreferrer" className={`${btn} border-gray-200 bg-white text-pink-800 hover:bg-pink-50`}><MapPin size={20} /> Directions</a>
            : <span className={`${btn} border-gray-200 bg-white text-pink-800 opacity-50`} title="The salon hasn't added its address yet"><MapPin size={20} /> Directions</span>}
          <Link to={manage} className={`${btn} border-gray-200 bg-white text-pink-800 hover:bg-pink-50`}><Settings2 size={20} /> Manage</Link>
        </div>
      </div>

      {(credits > 0 || result.code) && (
        <div className="bg-pink-50/60 px-5 py-3 text-sm text-gray-700 flex items-center justify-between gap-3">
          {copyId
            ? <span className="text-gray-600">Booking ID <span className="font-mono font-bold text-gray-900 tracking-wider select-all">{result.code}</span></span>
            : credits > 0
            ? <span className="flex items-center gap-2"><Star size={14} className="text-pink-700 shrink-0" /><span><b>+{credits} credit{credits === 1 ? '' : 's'}</b> after your visit</span></span>
            : <span />}
          {result.code && (copyId
            ? <button type="button" onClick={copy} className="min-h-8 font-semibold text-pink-700 flex items-center gap-1 shrink-0">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button>
            : <span className="text-xs text-gray-600 shrink-0">ID <span className="font-mono font-bold text-gray-900 tracking-wider select-all">{result.code}</span></span>)}
        </div>
      )}
    </div>
  )
}
