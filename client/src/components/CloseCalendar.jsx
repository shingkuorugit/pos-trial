import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/**
 * Month calendar for the Daily close date picker. `status` = Map<date, 'red' | 'yellow'> (utils/closeStatus.mjs):
 * a red dot = a day with sales that was never closed, yellow = closed but the count was off. Future days are disabled.
 */
export default function CloseCalendar({ value, today, status, onPick, onClose, t }) {
  const [month, setMonth] = useState(value.slice(0, 7)) // 'YYYY-MM'
  const [y, m] = month.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const shift = n => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`) }
  const atCurrentMonth = month >= today.slice(0, 7)
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]

  return (
    <>
      <button type="button" aria-label="Close calendar" onClick={onClose} className="fixed inset-0 z-40 cursor-default" />
      <div className="absolute left-0 top-full mt-2 z-50 w-72 rounded-2xl border border-gray-200 bg-white p-3 shadow-xl">
        <div className="flex items-center justify-between mb-2">
          <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="p-1.5 rounded-lg hover:bg-gray-100"><ChevronLeft size={16} /></button>
          <span className="text-sm font-semibold text-gray-900">{title}</span>
          <button type="button" onClick={() => shift(1)} disabled={atCurrentMonth} aria-label="Next month" className="p-1.5 rounded-lg hover:bg-gray-100 disabled:opacity-30"><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-gray-400 mb-1">
          {WEEK.map((w, i) => <span key={i}>{w}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {cells.map((date, i) => {
            if (!date) return <span key={`b${i}`} />
            const kind = status.get(date)
            const future = date > today
            const selected = date === value
            return (
              <button key={date} type="button" disabled={future}
                onClick={() => { onPick(date); onClose() }}
                aria-label={`${date}${kind === 'red' ? ', not closed' : kind === 'large' ? ', closed with a large difference' : kind === 'yellow' ? ', closed with a difference' : ''}`}
                className={`relative h-9 rounded-lg text-sm flex flex-col items-center justify-center ${
                  selected ? 'bg-pink-600 text-white font-semibold' : future ? 'text-gray-300' : 'text-gray-800 hover:bg-gray-100'
                } ${date === today && !selected ? 'ring-1 ring-pink-300' : ''}`}>
                {Number(date.slice(8))}
                {kind && <span className={`absolute bottom-1 w-1.5 h-1.5 rounded-full ${kind === 'red' ? 'bg-red-500' : kind === 'large' ? 'bg-orange-500' : 'bg-amber-400'} ${selected ? 'ring-1 ring-white' : ''}`} />}
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 pt-2 border-t border-gray-100 text-[11px] text-gray-500">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500" /> {t.close_calRed}</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-500" /> {t.close_calLarge}</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400" /> {t.close_calYellow}</span>
        </div>
      </div>
    </>
  )
}
