import { useState } from 'react'
import { Link } from 'react-router-dom'
import { X, CalendarDays, AlertTriangle } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import {
  formatDateLabel, shiftsForDate, regularShiftsFor, formatTime, shiftMinutes, formatHours,
  validateShifts, toMinutes, formatMinutes,
} from '../../utils/schedule.mjs'
import ShiftEditor from './ShiftEditor.jsx'

/**
 * Change one tech's hours for one date (a single-day override of their regular hours).
 * bookings: [{ start, end, label }] this tech already has that day (minutes) — warns
 * if the new hours would leave any of them outside.
 * isAdmin: owner view (links to the tech profile for time off).
 */
export default function EditDayModal({ tech, date, data, bookings = [], isAdmin = false, onClose, onSaved }) {
  const { t } = useLanguage()
  const resolved = shiftsForDate(data, tech.id, date)
  const regular = regularShiftsFor(data.patterns, tech.id, date)
  const timeOffRow = data.timeOff.find(r => r.tech_id === tech.id && r.start_date <= date && r.end_date >= date)
  const [shifts, setShifts] = useState(resolved.source === 'time_off' ? [] : resolved.shifts)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const outside = bookings.filter(b => !shifts.some(s => b.start >= toMinutes(s.start) && b.end <= toMinutes(s.end)))

  async function act(fn) {
    setSaving(true); setError('')
    try { await fn(); await onSaved() } catch (err) { setError(err.message); setSaving(false) }
  }

  const save = () => act(async () => {
    const err = validateShifts(shifts)
    if (err) throw new Error(err)
    await db.setShiftOverride(tech.id, date, shifts)
  })
  const reset = () => act(() => db.clearShiftOverride(tech.id, date))

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full max-w-md p-5 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-900">{tech.name}</h3>
            <p className="text-sm text-gray-500 flex items-center gap-1">
              <CalendarDays size={14} /> {formatDateLabel(date, { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>

        {timeOffRow ? (
          <p className="text-sm text-gray-600 bg-gray-50 rounded-lg px-3 py-2 mb-4">
            {t.sd_timeOff.replace('{name}', tech.name)}{timeOffRow.reason ? ` (${timeOffRow.reason})` : ''}{' '}
            {isAdmin
              ? <Link to={`/admin/techs/${tech.id}`} className="text-pink-600 hover:underline">{t.sd_timeOffAdmin}</Link>
              : t.sd_timeOffTech}
          </p>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-3">
              {t.sd_regularIs.replace('{x}', regular.length ? regular.map(s => `${formatTime(s.start)} – ${formatTime(s.end)}`).join(', ') : t.sd_notWorking)}
            </p>
            <ShiftEditor shifts={shifts} onChange={setShifts} />
            <p className="text-xs text-gray-400 mt-2">{t.sd_total.replace('{h}', formatHours(shiftMinutes(shifts)))}</p>
            {outside.length > 0 && (
              <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
                <p className="font-semibold flex items-center gap-1"><AlertTriangle size={13} /> {t.sd_outside.replace('{n}', outside.length)}</p>
                <ul className="mt-1 list-disc pl-4">
                  {outside.map((b, i) => <li key={i}>{formatMinutes(b.start)}–{formatMinutes(b.end)} {b.label}</li>)}
                </ul>
                <p className="mt-1">{t.sd_outsideHint}</p>
              </div>
            )}
          </>
        )}

        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

        <div className="flex flex-wrap gap-2 mt-5">
          {resolved.source === 'override' && (
            <button onClick={reset} disabled={saving}
              className="border border-gray-300 text-gray-700 rounded-lg px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50">
              {t.sd_reset}
            </button>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.sd_cancel}</button>
          {!timeOffRow && (
            <button onClick={save} disabled={saving}
              className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
              {saving ? t.sd_saving : outside.length ? t.sd_saveAnyway : t.sd_save}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

