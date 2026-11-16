import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { torontoToday } from '../../utils/calculations.js'
import {
  addDays, mondayOf, weekDates, formatDateLabel, shiftsForDate,
  formatTime, shiftMinutes, formatHours, validateShifts, techColor, patternForDate, WEEKDAYS, salonToUtc,
} from '../../utils/schedule.mjs'
import ShiftEditor from '../../components/booking/ShiftEditor.jsx'
import EditDayModal from '../../components/booking/EditDayModal.jsx'
import { bookingsByTechDay } from '../../utils/calendar.js'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import { ChevronLeft, ChevronRight, X, Repeat, Copy, AlertTriangle } from 'lucide-react'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'

export default function Shifts() {
  const { role } = useAuth()
  const { t } = useLanguage()
  const isOwner = role === 'owner'
  const today = torontoToday()
  const [monday, setMonday] = useState(() => mondayOf(today))
  const [techs, setTechs] = useState([])
  const [data, setData] = useState({ patterns: [], overrides: [], timeOff: [] })
  const [bookings, setBookings] = useState(new Map())
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // { tech, date }
  const [regularFor, setRegularFor] = useState(null) // tech whose regular weekly hours are being edited
  const [reloadKey, setReloadKey] = useState(0)

  const dates = weekDates(monday)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      db.getTechs(), db.getShiftData(monday, addDays(monday, 6)),
      db.getCalendarData(salonToUtc(monday, 0).toISOString(), salonToUtc(addDays(monday, 7), 0).toISOString()).catch(() => ({ appointments: [] })),
    ]).then(([ts, shiftData, cal]) => {
      if (cancelled) return
      setBookings(bookingsByTechDay(cal.appointments))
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
      {isOwner && (
        <Link to="/admin/settings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
          <ChevronLeft size={16} /> {t.ad_admin}
        </Link>
      )}
      <SetupReviewBanner area="shifts" />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.sh_title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {t.sh_introA} <strong>{t.sh_introBold}</strong> {t.sh_introB}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMonday(mondayOf(today))}
            className="border border-gray-300 text-gray-700 rounded-lg px-3 py-1.5 text-sm hover:bg-gray-50">{t.sh_thisWeek}</button>
          <div className="flex items-center border border-gray-300 rounded-lg bg-white">
            <button onClick={() => setMonday(m => addDays(m, -7))} className="p-1.5 hover:bg-gray-50 rounded-l-lg"><ChevronLeft size={18} /></button>
            <span className="px-2 text-sm font-medium text-gray-700 min-w-[170px] text-center">{rangeLabel}</span>
            <button onClick={() => setMonday(m => addDays(m, 7))} className="p-1.5 hover:bg-gray-50 rounded-r-lg"><ChevronRight size={18} /></button>
          </div>
        </div>
      </div>

      {!loading && (() => {
        const missing = techs.filter(x => !patternForDate(data.patterns, x.id, dates[6]))
        if (!missing.length) return null
        return (
          <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4 text-sm text-amber-900">
            <AlertTriangle size={16} className="shrink-0" />
            <span className="mr-1">{t.sh_noRegular}</span>
            {missing.map(x => (
              <button key={x.id} onClick={() => setRegularFor(x)}
                className="rounded-full bg-white border border-amber-300 px-2.5 py-0.5 font-medium hover:border-pink-400 hover:text-pink-700">
                {x.name}
              </button>
            ))}
          </div>
        )
      })()}

      {loading ? (
        <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>
      ) : techs.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-400">{t.sh_noTechs}</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left px-3 py-2 font-medium text-gray-600 w-44">{t.sh_member}</th>
                {dates.map(d => {
                  const closed = closedDay(d)
                  return (
                    <th key={d} className={`px-2 py-2 font-medium text-center ${d === today ? 'text-pink-700' : 'text-gray-600'}`}>
                      <div>{formatDateLabel(d, { weekday: 'short' })}</div>
                      <div className="text-xs font-normal">{formatDateLabel(d, { month: 'short', day: 'numeric' })}</div>
                      {closed && <div className="text-[10px] font-semibold text-red-600 uppercase">{t.ad_closed}</div>}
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
                      <Link to={isOwner ? `/admin/techs/${tech.id}` : '#'} onClick={e => { if (!isOwner) e.preventDefault() }}
                        className={`flex items-center gap-2 group ${isOwner ? '' : 'cursor-default'}`}>
                        <span className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-gray-800 shrink-0"
                          style={{ background: techColor(tech) }}>
                          {tech.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium text-gray-900 group-hover:text-pink-700 truncate">{tech.name}</span>
                          <span className="block text-xs text-gray-400">{formatHours(total)}</span>
                        </span>
                      </Link>
                      <button type="button" onClick={() => setRegularFor(tech)}
                        className="mt-1.5 flex items-center gap-1 text-xs font-medium text-pink-600 hover:text-pink-800">
                        <Repeat size={12} /> {t.sh_regular}
                      </button>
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
                            {r.source === 'closed' && <span>{t.ad_closed}</span>}
                            {r.source === 'time_off' && <span>{t.sh_timeOff}{r.reason ? ` · ${r.reason}` : ''}</span>}
                            {!blocked && r.shifts.length === 0 && <span className="block text-center pt-3">+</span>}
                            {!blocked && r.shifts.map((s, i) => (
                              <span key={i} className="block font-medium text-gray-800 whitespace-nowrap">
                                {formatTime(s.start)} – {formatTime(s.end)}
                              </span>
                            ))}
                            {r.source === 'override' && <span className="block text-[10px] text-pink-700 font-semibold mt-0.5">{t.sh_changed}</span>}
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

      {regularFor && (
        <RegularHoursModal
          tech={regularFor}
          techs={techs}
          patterns={data.patterns}
          today={today}
          isOwner={isOwner}
          onClose={() => setRegularFor(null)}
          onSaved={async () => { setRegularFor(null); await load() }}
        />
      )}

      {editing && (
        <EditDayModal
          tech={editing.tech}
          date={editing.date}
          data={data}
          bookings={bookings.get(`${editing.tech.id}|${editing.date}`) ?? []}
          isAdmin={isOwner}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load() }}
        />
      )}
    </div>
  )
}

/** Current weekly hours of a tech as 7 lists (Mon…Sun), from their pattern's week 1. */
function weekFromPattern(pattern) {
  return WEEKDAYS.map(({ day }) => (pattern?.shifts ?? [])
    .filter(x => (x.week ?? 1) === 1 && x.day === day)
    .map(x => ({ start: x.start, end: x.end }))
    .sort((a, b) => a.start.localeCompare(b.start)))
}

/**
 * Regular weekly hours for one tech (e.g. Mon 8am–7pm, Wed off …). Repeats every
 * week from today; single-day changes made on the grid still win over it.
 */
function RegularHoursModal({ tech, techs, patterns, today, isOwner, onClose, onSaved }) {
  const { t } = useLanguage()
  const current = patternForDate(patterns, tech.id, today) ?? patterns.filter(p => p.tech_id === tech.id && p.start_date > today)[0] ?? null
  const rotating = (current?.repeat_weeks ?? 1) > 1
  const [week, setWeek] = useState(() => weekFromPattern(current))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const others = techs.filter(x => x.id !== tech.id && patternForDate(patterns, x.id, today))
  const total = week.reduce((sum, list) => sum + shiftMinutes(list), 0)

  function setDay(i, list) { setWeek(w => w.map((d, idx) => (idx === i ? list : d))) }
  function copyToAll(i) {
    const src = week[i]
    setWeek(w => w.map((d, idx) => (idx === i ? d : src.map(x => ({ ...x })))))
  }
  function copyFrom(id) {
    const p = patternForDate(patterns, id, today)
    if (p) setWeek(weekFromPattern(p))
  }

  async function save() {
    setError('')
    for (const [i, list] of week.entries()) {
      const err = validateShifts(list)
      if (err) { setError(`${t.ad_weekdays[i]}: ${err}`); return }
    }
    setSaving(true)
    try {
      const shifts = week.flatMap((list, i) => list.map(x => ({ week: 1, day: WEEKDAYS[i].day, start: x.start, end: x.end })))
      if (shifts.length) await db.saveShiftPattern(tech.id, { startDate: today, repeatWeeks: 1, shifts })
      else await db.endShiftPatterns(tech.id, today)
      await onSaved()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full max-w-xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between px-5 pt-5 pb-3 border-b border-gray-100">
          <div>
            <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Repeat size={16} /> {fill(t.sh_modalTitle, { name: tech.name })}</h3>
            <p className="text-xs text-gray-500 mt-0.5">{t.sh_modalSub}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {rotating && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mb-3">
              {fill(t.sh_rotating, { name: tech.name, n: current.repeat_weeks })}{' '}
              {isOwner
                ? <>{t.sh_rotOwnerA} <Link to={`/admin/techs/${tech.id}`} className="underline">{t.sh_profile}</Link> {t.sh_rotOwnerB}</>
                : t.sh_rotOther}
            </p>
          )}
          {others.length > 0 && (
            <div className="flex items-center gap-2 mb-3 text-sm">
              <span className="text-gray-500">{t.sh_copyFrom}</span>
              <select defaultValue="" onChange={e => { if (e.target.value) copyFrom(e.target.value); e.target.value = '' }}
                className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white">
                <option value="">{t.sh_anotherTech}</option>
                {others.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
          )}
          <div className="divide-y divide-gray-100">
            {WEEKDAYS.map((wd, i) => (
              <div key={wd.day} className="py-2.5 flex gap-3">
                <div className="w-24 shrink-0 pt-1.5">
                  <p className="text-sm font-medium text-gray-800">{t.ad_weekdays[i]}</p>
                  {week[i].length > 0 && (
                    <button type="button" onClick={() => copyToAll(i)} title={t.sh_copyEveryT}
                      className="flex items-center gap-1 text-[11px] text-gray-400 hover:text-pink-600 mt-0.5">
                      <Copy size={10} /> {t.sh_copyEvery}
                    </button>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <ShiftEditor shifts={week[i]} onChange={list => setDay(i, list)} compact />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">{fill(t.sh_totalWeek, { h: formatHours(total) })}</span>
          {error && <span className="text-sm text-red-600 w-full">{error}</span>}
          <div className="flex-1" />
          <button onClick={onClose} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.ad_cancel}</button>
          <button onClick={save} disabled={saving}
            className="bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? t.ad_saving : t.sh_saveRegular}
          </button>
        </div>
      </div>
    </div>
  )
}
