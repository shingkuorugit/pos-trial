import { Star } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { withText } from './visitParts.js'

const priceText = p => (p > 0 ? fmt(p) : 'TBD')
const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')

/** Signed-in "Review & confirm" card: when, who, where, what it costs. */
export function ReviewCard({ summary, salonName, address, onChange, note }) {
  const varies = summary.guests.some(g => g.services.some(x => !(x.price > 0)))
  const taxRate = summary.taxRate ?? 0
  const pct = (taxRate * 100).toFixed(2).replace(/\.?0+$/, '')
  const group = summary.guests.length > 1
  return (
    <div className="bg-white rounded-3xl border border-gray-200 p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-lg font-bold text-gray-900">{formatDateLabel(summary.date, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
          <p className="text-gray-700">{formatMinutes(summary.start)} – {formatMinutes(summary.end)}{group ? '' : ` · ${withText(summary.guests)}`}</p>
          <p className="text-sm text-gray-500 mt-0.5">{[salonName, address].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" onClick={onChange} className="shrink-0 min-h-10 px-1 text-sm font-semibold text-pink-700 hover:underline">Change</button>
      </div>
      <div className="mt-4 pt-4 border-t border-gray-100 flex flex-col gap-1.5">
        {summary.guests.map(g => (
          <div key={g.index} className={group ? 'mb-1' : ''}>
            {group && <p className="text-xs font-bold text-pink-600 uppercase tracking-wide mt-1 mb-0.5">{g.name} <span className="normal-case font-medium text-gray-500">· {withText([g])}</span></p>}
            {g.services.map((s, i) => (
              <div key={i} className="flex justify-between gap-3 py-0.5 text-gray-800">
                <span>{s.name}</span><span className="whitespace-nowrap">{priceText(s.price)}</span>
              </div>
            ))}
          </div>
        ))}
        {taxRate > 0 && (
          <div className="flex justify-between gap-3 text-sm text-gray-500 pt-1">
            <span>Tax ({pct}%)</span>
            <span>{varies ? (summary.taxAmount > 0 ? `${fmt(summary.taxAmount)} + TBD` : 'TBD') : fmt(summary.taxAmount ?? 0)}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 pt-2 text-lg font-bold text-gray-900">
          <span>Total</span><span>{totalText(summary.total, varies)}</span>
        </div>
        <p className="text-sm text-gray-500">Nothing to pay now. You&apos;ll pay at the salon.{varies && ' TBD prices are set at the salon.'}</p>
        {note}
      </div>
    </div>
  )
}

/** "+N credits with this visit" (only while the salon's loyalty program is on). */
export function CreditsCard({ loyalty, subtotal }) {
  if (!loyalty || !(loyalty.spend > 0)) return null
  const earn = Math.floor((Number(subtotal) || 0) / loyalty.spend)
  const have = loyalty.credits ?? 0
  return (
    <div className="flex items-center gap-4 rounded-3xl bg-pink-50 px-5 py-4">
      <Star size={22} className="text-pink-700 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold text-gray-900">
          {earn > 0 ? `Earn +${earn} credit${earn === 1 ? '' : 's'} with this visit` : `Earn 1 credit for every ${fmt(loyalty.spend)} you spend`}
        </p>
        <p className="text-sm text-gray-600">You have {have} credit{have === 1 ? '' : 's'}{earn > 0 ? ' · added when you pay, based on your final bill' : ''}</p>
      </div>
    </div>
  )
}

