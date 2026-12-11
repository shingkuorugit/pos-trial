import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { formatDateLabel } from '../utils/schedule.mjs'

/**
 * Red notice listing past days that have sales but no daily close. Each day is a link to that day's close
 * (or, when `onPick` is given, a button that switches the open Daily close page to that day).
 */
export default function UnclosedDays({ days, t, onPick, ownerOnlyBefore }) {
  if (!days?.length) return null
  const label = d => formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' })
  const chip = 'inline-flex items-center rounded-full bg-white border border-red-300 text-red-800 text-xs font-semibold px-3 py-1.5 hover:bg-red-100'
  return (
    <div className="mb-5 rounded-xl border border-red-300 bg-red-50 px-4 py-3" role="alert">
      <p className="flex items-center gap-2 text-sm font-semibold text-red-800"><AlertTriangle size={16} /> {t.td_unclosedTitle} ({days.length})</p>
      <p className="text-xs text-red-700 mt-0.5">{t.td_unclosedHint}</p>
      <div className="flex flex-wrap gap-2 mt-2">
        {days.map(d => onPick
          ? <button key={d} type="button" onClick={() => onPick(d)} className={chip}>{label(d)}</button>
          : <Link key={d} to={`/daily-close?date=${d}`} className={chip}>{label(d)}</Link>)}
      </div>
      {ownerOnlyBefore && days.some(d => d < ownerOnlyBefore) && (
        <p className="text-xs text-red-700 mt-2">{t.td_unclosedOwnerOnly}</p>
      )}
    </div>
  )
}
