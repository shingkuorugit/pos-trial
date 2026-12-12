import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { formatDateLabel } from '../utils/schedule.mjs'

/**
 * Red notice listing past days that have sales but no daily close. Each day is a link to that day's close
 * (or, when `onPick` is given, a button that switches the open Daily close page to that day).
 */
export default function UnclosedDays({ days, t, onPick, ownerOnlyBefore, variance = false }) {
  if (!days?.length) return null
  const label = d => formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' })
  // variance = closed days that were off by more than the owner's limit (orange); otherwise days never closed (red)
  const tone = variance
    ? { box: 'border-orange-300 bg-orange-50', head: 'text-orange-800', sub: 'text-orange-700', chip: 'border-orange-300 text-orange-800 hover:bg-orange-100' }
    : { box: 'border-red-300 bg-red-50', head: 'text-red-800', sub: 'text-red-700', chip: 'border-red-300 text-red-800 hover:bg-red-100' }
  const chip = `inline-flex items-center rounded-full bg-white border ${tone.chip} text-xs font-semibold px-3 py-1.5`
  return (
    <div className={`mb-5 rounded-xl border ${tone.box} px-4 py-3`} role="alert">
      <p className={`flex items-center gap-2 text-sm font-semibold ${tone.head}`}><AlertTriangle size={16} /> {variance ? t.td_varianceTitle : t.td_unclosedTitle} ({days.length})</p>
      <p className={`text-xs ${tone.sub} mt-0.5`}>{variance ? t.td_varianceHint : t.td_unclosedHint}</p>
      <div className="flex flex-wrap gap-2 mt-2">
        {days.map(d => onPick
          ? <button key={d} type="button" onClick={() => onPick(d)} className={chip}>{label(d)}</button>
          : <Link key={d} to={`/daily-close?date=${d}`} className={chip}>{label(d)}</Link>)}
      </div>
      {!variance && ownerOnlyBefore && days.some(d => d < ownerOnlyBefore) && (
        <p className="text-xs text-red-700 mt-2">{t.td_unclosedOwnerOnly}</p>
      )}
    </div>
  )
}
