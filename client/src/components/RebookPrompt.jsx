import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { addDays, formatDateLabel } from '../utils/schedule.mjs'

const WEEKS = [2, 3, 4, 6]

/** After checkout: "Book Lan's next visit?" — opens the calendar with the visit pre-filled. */
export default function RebookPrompt({ t, name, baseDate, onPick, onSkip }) {
  const [custom, setCustom] = useState('')
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl p-5">
        <div className="flex items-start gap-3 mb-4">
          <span className="w-10 h-10 rounded-full bg-pink-100 text-pink-600 flex items-center justify-center shrink-0"><CalendarPlus size={20} /></span>
          <div>
            <h2 className="font-bold text-gray-900">{t.rb_title.replace('{name}', name || 'Walk-in')}</h2>
            <p className="text-sm text-gray-500 mt-0.5">{t.rb_sub}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {WEEKS.map(n => {
            const d = addDays(baseDate, n * 7)
            return (
              <button key={n} type="button" onClick={() => onPick(d)}
                className="rounded-xl border border-gray-200 px-3 py-2.5 text-left hover:border-pink-400 hover:bg-pink-50">
                <span className="block text-sm font-semibold text-gray-900">{t.rb_weeks.replace('{n}', n)}</span>
                <span className="block text-xs text-gray-500">{formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-2 mt-3">
          <input type="date" value={custom} min={addDays(baseDate, 1)} onChange={e => setCustom(e.target.value)}
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" aria-label={t.rb_pick} />
          <button type="button" disabled={!custom} onClick={() => onPick(custom)}
            className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">{t.rb_pick}</button>
        </div>
        <button type="button" onClick={onSkip} className="w-full mt-3 text-sm text-gray-500 hover:text-gray-800 py-2">{t.rb_no}</button>
      </div>
    </div>
  )
}
