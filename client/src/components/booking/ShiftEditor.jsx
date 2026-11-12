import { Plus, Trash2 } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { fromMinutes, formatTime, toMinutes, DEFAULT_SHIFT } from '../../utils/schedule.mjs'

// 5:00am → 11:45pm in 15-minute steps
const TIME_OPTIONS = Array.from({ length: (24 - 5) * 4 }, (_, i) => fromMinutes(5 * 60 + i * 15))
export function TimeSelect({ value, onChange, min, className = '' }) {
  const options = min ? TIME_OPTIONS.filter(t => toMinutes(t) > toMinutes(min)) : TIME_OPTIONS
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className={`border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500 ${className}`}
    >
      {!options.includes(value) && <option value={value}>{formatTime(value)}</option>}
      {options.map(t => <option key={t} value={t}>{formatTime(t)}</option>)}
    </select>
  )
}

/**
 * Edits a list of shifts for one day: [{ start, end }, …].
 * An empty list means "not working".
 */
export default function ShiftEditor({ shifts, onChange, compact = false }) {
  const { t } = useLanguage()
  function update(i, patch) {
    onChange(shifts.map((s, idx) => (idx === i ? { ...s, ...patch } : s)))
  }

  function addShift() {
    const last = shifts[shifts.length - 1]
    if (!last) return onChange([{ ...DEFAULT_SHIFT }])
    // Next shift starts 1h after the last one ends (e.g. after a lunch break)
    const start = Math.min(toMinutes(last.end) + 60, 22 * 60)
    onChange([...shifts, { start: fromMinutes(start), end: fromMinutes(Math.min(start + 180, 23 * 60 + 45)) }])
  }

  function remove(i) {
    onChange(shifts.filter((_, idx) => idx !== i))
  }

  return (
    <div className="flex flex-col gap-2">
      {shifts.length === 0 && (
        <p className="text-sm text-gray-400 italic">{t.se_notWorking}</p>
      )}
      {shifts.map((s, i) => (
        <div key={i} className="flex items-center gap-2 flex-wrap">
          <TimeSelect value={s.start} onChange={v => {
            const patch = { start: v }
            if (toMinutes(s.end) <= toMinutes(v)) patch.end = fromMinutes(Math.min(toMinutes(v) + 60, 23 * 60 + 45))
            update(i, patch)
          }} />
          <span className="text-gray-400 text-sm">–</span>
          <TimeSelect value={s.end} min={s.start} onChange={v => update(i, { end: v })} />
          <button
            type="button"
            onClick={() => remove(i)}
            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg"
            title="Remove shift"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addShift}
        className={`flex items-center gap-1 text-sm font-medium text-pink-600 hover:text-pink-700 w-fit ${compact ? '' : 'mt-1'}`}
      >
        <Plus size={14} /> {shifts.length === 0 ? t.se_add : t.se_addAnother}
      </button>
    </div>
  )
}
