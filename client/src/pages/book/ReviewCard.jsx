import { MapPin, Star } from 'lucide-react'
import PointsCard from './PointsCard.jsx'
import { creditsFor } from '../../utils/pointsBar.mjs'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { withText } from './visitParts.js'
import { nameCase } from '../../utils/textCase.mjs'

const priceText = p => (p > 0 ? fmt(p) : 'TBD')
const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')

/**
 * Signed-in "Review & confirm": one card. Brand-colour header (date, time · length · guests, Change),
 * then the schedule per guest (a guest's name is typed right beside their label), total, and where / credits.
 * `onGuestName(index, value)` + `guestNames` turn the guest labels into optional name boxes.
 */
export function ReviewCard({ summary, salonName, address, onChange, loyalty = null, onGuestName = null, guestNames = [], selfIn = true }) {
  const varies = summary.guests.some(g => g.services.some(x => !(x.price > 0)))
  const taxRate = summary.taxRate ?? 0
  const group = summary.guests.length > 1 || !selfIn
  const minutes = (summary.end ?? summary.start) - summary.start
  const subtotal = summary.subtotal ?? summary.total
  const credits = loyalty && loyalty.spend > 0 ? creditsFor(summary.subtotal, loyalty.spend) : 0
  return (
    <div className="rounded-3xl overflow-hidden border border-gray-200 bg-white">
      <div className="bg-pink-800 text-white p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-pink-100">Your appointment</p>
          <button type="button" onClick={onChange} className="min-h-8 text-sm font-semibold underline">Change</button>
        </div>
        <h2 className="book-heading text-3xl font-semibold mt-3">{formatDateLabel(summary.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h2>
        <p className="text-lg font-semibold mt-1">{formatMinutes(summary.start)}{minutes > 0 ? ` · ${minutes} min` : ''}{group ? ` · ${summary.guests.length} guests` : ''}</p>
      </div>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-lg font-semibold text-gray-900">Your schedule</p>
          {minutes > 0 && <span className="rounded-full bg-pink-50 px-3 py-1 text-sm font-semibold text-gray-700">{minutes} min visit</span>}
        </div>
        {summary.guests.map((g, gi) => {
          const first = g.services[0]
          const dur = (g.services[g.services.length - 1]?.end ?? first?.start) - (first?.start ?? 0)
          return (
            <div key={g.index} className={`mt-4 ${gi > 0 ? 'pt-4 border-t border-gray-100' : ''}`}>
              {group && (
                <div className="flex items-center gap-3 mb-2">
                  <p className="text-xs font-semibold text-pink-700 uppercase tracking-[0.12em] shrink-0">{selfIn && g.index === 0 ? 'You' : `Guest ${g.index + 1}`}</p>
                  {!(selfIn && g.index === 0) && onGuestName && (
                    <input placeholder="Add name (optional)" value={guestNames[g.index] ?? ''} maxLength={60}
                      onChange={e => onGuestName(g.index, nameCase(e.target.value))}
                      className="flex-1 min-w-0 rounded-full border border-gray-200 bg-pink-50/40 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                  )}
                </div>
              )}
              <div className="flex gap-4">
                <div className="w-20 shrink-0">
                  <p className="font-semibold text-gray-900">{formatMinutes(first.start)}</p>
                  {dur > 0 && <p className="text-sm text-gray-500">{dur} min</p>}
                </div>
                <div className="flex-1 min-w-0">
                  {g.services.map((s, i) => (
                    <div key={i} className="flex justify-between gap-3 text-gray-900"><span>{s.name}</span><span className="whitespace-nowrap">{priceText(s.price)}</span></div>
                  ))}
                  <p className="text-sm text-gray-500 mt-0.5">{withText([g])}</p>
                </div>
              </div>
            </div>
          )
        })}
        <div className="mt-4 pt-4 border-t border-gray-100">
          {summary.promoDiscount > 0 && <p className="text-sm text-green-700 font-medium mb-1">{summary.promoName}: −{fmt(summary.promoDiscount)}</p>}
          <div className="flex justify-between text-lg font-bold text-gray-900"><span>Total</span><span>{totalText(summary.total, varies)}</span></div>
          <p className="text-sm text-gray-500">
            {taxRate > 0 ? `${totalText(subtotal, varies)} + ${varies && !(summary.taxAmount > 0) ? 'TBD' : fmt(summary.taxAmount ?? 0)} tax · ` : ''}
            nothing to pay now, pay at the salon{varies ? '. TBD prices are set at the salon' : ''}
          </p>
        </div>
      </div>
      {(address || salonName || credits > 0) && (
        <div className="bg-pink-50/60 px-5 py-3 text-sm text-gray-700 flex flex-col gap-1">
          {(salonName || address) && <p className="flex items-center gap-2"><MapPin size={14} className="text-pink-700 shrink-0" /> {[salonName, address].filter(Boolean).join(' · ')}</p>}
          {credits > 0 && <p className="flex items-center gap-2"><Star size={14} className="text-pink-700 shrink-0" /> +{credits} credit{credits === 1 ? '' : 's'} added after your visit</p>}
        </div>
      )}
    </div>
  )
}

/** What this visit adds to the client's credits (only while the salon's loyalty program is on). */
export function CreditsCard({ loyalty, subtotal }) {
  if (!loyalty || !(loyalty.spend > 0)) return null
  return (
    <PointsCard earned={loyalty.credits ?? 0} pending={creditsFor(subtotal, loyalty.spend)} goal={loyalty.goal ?? 0}
      value={loyalty.value} spend={loyalty.spend} when="this visit" />
  )
}

