import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { addDays, formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import ScrollRow from './ScrollRow.jsx'

const WINDOW = 14

/**
 * Date strip + start times.
 * fetchSlots(from, days) → { slots: {date: [{start, spread}]}, nextAvailable, lastDate }
 * `spread` = minutes between the earliest and latest guest's own start for that
 * option (0 = everyone starts together). When a date has more than one spread
 * value on offer, the smallest one is highlighted as the closest match.
 * `afterDates` (optional): rendered between the date strip and the times grid
 * — used by the booking page's merged tech+time step to list techs there.
 */
export default function DateTimePicker({ today, lastDate, fetchSlots, selected, onSelect, refreshKey = 0, afterDates = null }) {
  const [from, setFrom] = useState(today)
  const [data, setData] = useState(null)
  const [date, setDate] = useState(selected?.date ?? null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchSlots(from, WINDOW)
      .then(res => {
        if (cancelled) return
        setData(res)
        setError('')
        setDate(d => {
          if (d && res.slots[d]?.length) return d
          return Object.keys(res.slots).sort().find(k => res.slots[k].length) ?? null
        })
      })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true; setData(null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, refreshKey])

  const days = Array.from({ length: WINDOW }, (_, i) => addDays(from, i)).filter(d => d <= lastDate)
  const loading = !data && !error
  const times = date && data ? data.slots[date] ?? [] : []
  // Only worth flagging a "closest" option when this date actually offers more
  // than one spread value — otherwise (solo, or a fully flexible group day)
  // every option is equally good and highlighting one would be meaningless.
  const spreadValues = [...new Set(times.map(t => t.spread))]
  const bestSpread = spreadValues.length > 1 ? Math.min(...spreadValues) : null

  const monthLabel = formatDateLabel(days[0] ?? from, { month: 'long', year: 'numeric' })
  const canBack = from > today
  const canForward = addDays(from, WINDOW) <= lastDate

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="font-semibold text-gray-900">{monthLabel}</p>
        <div className="flex gap-1">
          <button type="button" disabled={!canBack} onClick={() => setFrom(f => { const n = addDays(f, -WINDOW); return n < today ? today : n })}
            className="p-2 rounded-full border border-gray-200 disabled:opacity-30 hover:bg-gray-50" aria-label="Earlier dates">
            <ChevronLeft size={18} />
          </button>
          <button type="button" disabled={!canForward} onClick={() => setFrom(f => addDays(f, WINDOW))}
            className="p-2 rounded-full border border-gray-200 disabled:opacity-30 hover:bg-gray-50" aria-label="Later dates">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <ScrollRow className="-mx-4" innerClassName="gap-2 px-4 py-0.5 snap-x scroll-px-4">
        {days.map(d => {
          const has = data?.slots[d]?.length > 0
          const active = d === date
          return (
            <button
              key={d}
              type="button"
              disabled={!data || !has}
              onClick={() => setDate(d)}
              className={`snap-start shrink-0 w-14 py-2 rounded-2xl border text-center transition-colors ${
                active ? 'bg-pink-600 border-pink-600 text-white'
                  : has ? 'bg-white border-gray-200 text-gray-900 hover:border-pink-400'
                    : 'bg-gray-50 border-gray-100 text-gray-300'
              }`}
            >
              <span className="block text-[11px] uppercase">{formatDateLabel(d, { weekday: 'short' })}</span>
              <span className="block text-lg font-bold leading-tight">{formatDateLabel(d, { day: 'numeric' })}</span>
            </button>
          )
        })}
      </ScrollRow>

      {afterDates && <div className="mt-6">{afterDates}</div>}

      <div className="mt-6 min-h-[160px]">
        {loading && (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-400">
            <Loader2 size={16} className="animate-spin" /> Finding available times…
          </div>
        )}
        {error && <p className="text-sm text-red-600 py-6 text-center">{error}</p>}
        {data && !date && (
          <div className="text-center py-8">
            <p className="text-sm text-gray-600">No availability in these dates.</p>
            {data.nextAvailable && (
              <button type="button" onClick={() => { setDate(data.nextAvailable); setFrom(data.nextAvailable) }}
                className="mt-3 text-sm font-semibold text-pink-600 hover:underline">
                Next available: {formatDateLabel(data.nextAvailable, { weekday: 'long', month: 'long', day: 'numeric' })} →
              </button>
            )}
            {!data.nextAvailable && <p className="text-sm text-gray-500 mt-1">Please call the salon to book.</p>}
          </div>
        )}
        {data && date && (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium text-gray-700">{formatDateLabel(date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            {times.length > 0 && (
              <div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {times.map(({ start: m, spread }) => {
                    const active = selected?.date === date && selected?.start === m
                    const isBest = bestSpread !== null && spread === bestSpread
                    return (
                      <button key={m} type="button" onClick={() => onSelect({ date, start: m })}
                        title={isBest ? 'Closest match for your group' : undefined}
                        className={`py-2.5 rounded-full border text-sm font-medium transition-colors flex flex-col items-center ${
                          active ? 'bg-pink-600 border-pink-600 text-white'
                            : isBest ? 'bg-green-50 border-green-400 text-green-900 hover:border-green-500'
                              : 'bg-pink-50/60 border-pink-200 text-gray-900 hover:border-pink-400'
                        }`}>
                        {formatMinutes(m)}
                        {isBest && <span className={`text-[10px] font-semibold uppercase tracking-wide ${active ? 'text-pink-100' : 'text-green-700'}`}>Closest</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
