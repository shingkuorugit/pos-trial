import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { torontoToday } from '../../utils/calculations.js'
import {
  addDays, mondayOf, weekDates, formatDateLabel, shiftsForDate, regularShiftsFor,
  formatTime, shiftMinutes, formatHours, validateShifts, techColor,
} from '../../utils/schedule.mjs'
import ShiftEditor from '../../components/booking/ShiftEditor.jsx'
import { ChevronLeft, ChevronRight, X, CalendarDays } from 'lucide-react'

export default function Shifts() {
  const today = torontoToday()
  const [monday, setMonday] = useState(() => mondayOf(today))
  const [techs, setTechs] = useState([])
  const [data, setData] = useState({ patterns: [], overrides: [], timeOff: [] })
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // { tech, date }
  const [reloadKey, setReloadKey] = useState(0)

  const dates = weekDates(monday)

  useEffect(() => {
    let cancelled = false
    Promise.all([db.getTechs(), db.getShiftData(monday, addDays(monday, 6))]).then(([ts, shiftData]) => {
      if (cancelled) return
      setTechs(ts.filter(t => t.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)))
      setData(shiftData)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [monday, reloadKey])

  const load = () => setReloadKey(k => k + 1)

  const closedDay = d => data.timeOff.find(r => r.tech_id == null && r.start_date <= d && r.end_date >= d)

  const rangeLabel = `${formatDateLabel(dates[0], { month: 'short', day: 'numeric' })} – ${formatDateLabel(dates[6], { month: 'short', day: 'numeric', year: 'numeric' })}`

  return (
    <div>
      <Link to="/admin/settings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
        <ChevronLeft size={16} /> Admin
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Scheduled shifts</h1>
          <p className="text-sm text-gray-500 mt-0.5">Click a day to change it. Click a name to edit regular shifts.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMonday(mondayOf(today))}
            className="border border-gray-300 text-gray-700 rounded-lg px-3 py-1.5 text-sm hover:bg-gray-50">This week</button>
          <div className="flex items-center border border-gray-300 rounded-lg bg-white">
            <button onClick={() => setMonday(m => addDays(m, -7))} className="p-1.5 hover:bg-gray-50 rounded-l-lg"><ChevronLeft size={18} /></button>
            <span className="px-2 text-sm font-medium text-gray-700 min-w-[170px] text-center">{rangeLabel}</span>
            <button onClick={() => setMonday(m => addDays(m, 7))} className="p-1.5 hover:bg-gray-50 rounded-r-lg"><ChevronRight size={18} /></button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
      ) : techs.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-400">No active techs.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left px-3 py-2 font-medium text-gray-600 w-44">Team member</th>
                {dates.map(d => {
                  const closed = closedDay(d)
                  return (
                    <th key={d} className={`px-2 py-2 font-medium text-center ${d === today ? 'text-pink-700' : 'text-gray-600'}`}>
                      <div>{formatDateLabel(d, { weekday: 'short' })}</div>
                      <div className="text-xs font-normal">{formatDateLabel(d, { month: 'short', day: 'numeric' })}</div>
                      {closed && <div className="text-[10px] font-semibold text-red-600 uppercase">Closed</div>}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {techs.map(tech => {
                const week = dates.map(d => shiftsForDate(data, tech.id, d))
                const total = week.reduce((sum, r) => sum + shiftMinutes(r.shifts), 0)
                return (
                  <tr key={tech.id} className="border-b border-gray-100 last:border-0">
                    <td className="px-3 py-2 align-top">
                      <Link to={`/admin/techs/${tech.id}`} className="flex items-center gap-2 group">
                        <span className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-gray-800 shrink-0"
                          style={{ background: techColor(tech) }}>
                          {tech.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium text-gray-900 group-hover:text-pink-700 truncate">{tech.name}</span>
                          <span className="block text-xs text-gray-400">{formatHours(total)}</span>
                        </span>
                      </Link>
                    </td>
                    {week.map((r, di) => {
                      const d = dates[di]
                      const blocked = r.source === 'closed' || r.source === 'time_off'
                      return (
                        <td key={d} className="px-1 py-1 align-top">
                          <button
                            type="button"
                            disabled={r.source === 'closed'}
                            onClick={() => setEditing({ tech, date: d })}
                            className={`w-full min-h-[52px] rounded-lg px-1.5 py-1 text-xs text-left transition-colors ${
                              blocked
                                ? 'bg-gray-100 text-gray-400 cursor-default'
                                : r.shifts.length
                                  ? 'hover:ring-2 hover:ring-pink-300'
                                  : 'border border-dashed border-gray-200 text-gray-300 hover:border-pink-300 hover:text-pink-400'
                            }`}
                            style={!blocked && r.shifts.length ? { background: techColor(tech) + '55' } : undefined}
                            title={r.reason || ''}
                          >
                            {r.source === 'closed' && <span>Closed</span>}
                            {r.source === 'time_off' && <span>Time off{r.reason ? ` · ${r.reason}` : ''}</span>}
                            {!blocked && r.shifts.length === 0 && <span className="block text-center pt-3">+</span>}
                            {!blocked && r.shifts.map((s, i) => (
                              <span key={i} className="block font-medium text-gray-800 whitespace-nowrap">
                                {formatTime(s.start)} – {formatTime(s.end)}
                              </span>
                            ))}
                            {r.source === 'override' && <span className="block text-[10px] text-pink-700 font-semibold mt-0.5">Changed</span>}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <EditDayModal
          tech={editing.tech}
          date={editing.date}
          data={data}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load() }}
        />
      )}
    </div>
  )
}

function EditDayModal({ tech, date, data, onClose, onSaved }) {
  const resolved = shiftsForDate(data, tech.id, date)
  const regular = regularShiftsFor(data.patterns, tech.id, date)
  const timeOffRow = data.timeOff.find(r => r.tech_id === tech.id && r.start_date <= date && r.end_date >= date)
  const [shifts, setShifts] = useState(resolved.source === 'time_off' ? [] : resolved.shifts)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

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
    <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl w-full max-w-md p-5" onClick={e => e.stopPropagation()}>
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
            {tech.name} has time off this day{timeOffRow.reason ? ` (${timeOffRow.reason})` : ''}.
            Remove it on their <Link to={`/admin/techs/${tech.id}`} className="text-pink-600 hover:underline">profile</Link> to add shifts.
          </p>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-3">
              Regular: {regular.length ? regular.map(s => `${formatTime(s.start)} – ${formatTime(s.end)}`).join(', ') : 'not working'}.
              Changes here only affect this one day.
            </p>
            <ShiftEditor shifts={shifts} onChange={setShifts} />
            <p className="text-xs text-gray-400 mt-2">Total: {formatHours(shiftMinutes(shifts))}</p>
          </>
        )}

        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

        <div className="flex flex-wrap gap-2 mt-5">
          {resolved.source === 'override' && (
            <button onClick={reset} disabled={saving}
              className="border border-gray-300 text-gray-700 rounded-lg px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50">
              Reset to regular
            </button>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">Cancel</button>
          {!timeOffRow && (
            <button onClick={save} disabled={saving}
              className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
