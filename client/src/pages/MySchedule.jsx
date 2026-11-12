import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Repeat, CalendarDays, Pencil } from 'lucide-react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { torontoToday } from '../utils/calculations.js'
import {
  addDays, mondayOf, weekDates, formatDateLabel, shiftsForDate, regularShiftsFor, formatTime,
  shiftMinutes, formatHours, techColor, salonToUtc, WEEKDAYS,
} from '../utils/schedule.mjs'
import { bookingsByTechDay } from '../utils/calendar.js'
import EditDayModal from '../components/booking/EditDayModal.jsx'

/** A tech's own week: regular hours (read-only) + change any upcoming day. */
export default function MySchedule() {
  const { techId } = useAuth()
  const { t } = useLanguage()
  const today = torontoToday()
  const [monday, setMonday] = useState(() => mondayOf(today))
  const [tech, setTech] = useState(null)
  const [data, setData] = useState(null)
  const [bookings, setBookings] = useState(new Map())
  const [editing, setEditing] = useState(null) // date
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState('')

  const dates = weekDates(monday)

  useEffect(() => {
    if (!techId) return
    let cancelled = false
    Promise.all([
      db.getTechs(),
      db.getShiftData(monday, addDays(monday, 6)),
      db.getCalendarData(salonToUtc(monday, 0).toISOString(), salonToUtc(addDays(monday, 7), 0).toISOString()).catch(() => ({ appointments: [] })),
    ]).then(([ts, sd, cal]) => {
      if (cancelled) return
      setTech(ts.find(x => x.id === techId) ?? null)
      setData({ ...sd, monday })
      setBookings(bookingsByTechDay(cal.appointments))
    }).catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [techId, monday, reloadKey])

  if (!techId) {
    return <div className="max-w-xl mx-auto bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-500">{t.ms_noTech}</div>
  }

  const loading = !data || data.monday !== monday || !tech
  const week = loading ? [] : dates.map(d => ({ date: d, ...shiftsForDate(data, techId, d) }))
  const total = week.reduce((s, r) => s + shiftMinutes(r.shifts), 0)
  const regular = loading ? [] : WEEKDAYS.map((wd, i) => ({ ...wd, shifts: regularShiftsFor(data.patterns, techId, dates[i]) }))
  const hasRegular = regular.some(r => r.shifts.length)
  const fmtShifts = list => list.map(s => `${formatTime(s.start)} – ${formatTime(s.end)}`).join(', ')
  const rangeLabel = `${formatDateLabel(dates[0], { month: 'short', day: 'numeric' })} – ${formatDateLabel(dates[6], { month: 'short', day: 'numeric' })}`

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900">{t.ms_nav}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-4">{t.ms_sub}</p>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

      {/* Week navigation */}
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setMonday(mondayOf(today))}
          className="border border-gray-300 bg-white text-gray-700 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-gray-50">{t.ms_thisWeek}</button>
        <div className="flex items-center border border-gray-300 rounded-lg bg-white">
          <button onClick={() => setMonday(m => addDays(m, -7))} className="p-1.5 hover:bg-gray-50 rounded-l-lg"><ChevronLeft size={18} /></button>
          <span className="px-2 text-sm font-medium text-gray-700 min-w-[130px] text-center">{rangeLabel}</span>
          <button onClick={() => setMonday(m => addDays(m, 7))} className="p-1.5 hover:bg-gray-50 rounded-r-lg"><ChevronRight size={18} /></button>
        </div>
        {!loading && <span className="ml-auto text-sm text-gray-500">{t.ms_weekTotal.replace('{h}', formatHours(total))}</span>}
      </div>

      {loading && !error && <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>}

      {!loading && (
        <>
          {/* Days */}
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100 mb-5">
            {week.map(r => {
              const blocked = r.source === 'closed' || r.source === 'time_off'
              const editable = r.date >= today && r.source !== 'closed'
              const count = (bookings.get(`${techId}|${r.date}`) ?? []).length
              return (
                <button key={r.date} type="button" disabled={!editable} onClick={() => setEditing(r.date)}
                  className={`w-full text-left px-4 py-3 flex items-center gap-3 ${editable ? 'hover:bg-gray-50' : 'cursor-default'} ${r.date < today ? 'opacity-50' : ''}`}>
                  <div className={`w-12 shrink-0 text-center rounded-lg py-1 ${r.date === today ? 'bg-pink-600 text-white' : 'bg-gray-50 text-gray-700'}`}>
                    <span className="block text-[11px] uppercase">{formatDateLabel(r.date, { weekday: 'short' })}</span>
                    <span className="block text-lg font-bold leading-tight">{formatDateLabel(r.date, { day: 'numeric' })}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    {blocked ? (
                      <p className="text-sm text-gray-400">{r.source === 'closed' ? t.ms_closed : t.ms_timeOff}{r.reason ? ` · ${r.reason}` : ''}</p>
                    ) : r.shifts.length ? (
                      <p className="text-sm font-semibold text-gray-900">{fmtShifts(r.shifts)}</p>
                    ) : (
                      <p className="text-sm text-gray-400">{t.ms_off}</p>
                    )}
                    <p className="text-xs text-gray-500 flex items-center gap-2 mt-0.5">
                      {r.source === 'override' && <span className="font-semibold text-pink-700">{t.ms_changed}</span>}
                      {count > 0 && <span className="flex items-center gap-1"><CalendarDays size={11} /> {t.ms_bookings.replace('{n}', count)}</span>}
                    </p>
                  </div>
                  {editable && <Pencil size={15} className="text-gray-300 shrink-0" />}
                </button>
              )
            })}
          </div>

          {/* Regular hours (set by the owner) */}
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-sm font-semibold text-gray-800 flex items-center gap-2 mb-2">
              <span className="w-3 h-3 rounded-full" style={{ background: techColor(tech) }} />
              <Repeat size={14} /> {t.ms_regular}
            </p>
            {!hasRegular ? (
              <p className="text-sm text-gray-500">{t.ms_notSet}</p>
            ) : (
              <dl className="grid grid-cols-[4rem_1fr] gap-y-1 text-sm">
                {regular.map(r => (
                  <div key={r.day} className="contents">
                    <dt className="text-gray-500">{formatDateLabel(dates[r.day - 1], { weekday: 'short' })}</dt>
                    <dd className={r.shifts.length ? 'text-gray-900' : 'text-gray-400'}>{r.shifts.length ? fmtShifts(r.shifts) : t.ms_off}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </>
      )}

      {editing && tech && data && (
        <EditDayModal
          tech={tech}
          date={editing}
          data={data}
          bookings={bookings.get(`${techId}|${editing}`) ?? []}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); setReloadKey(k => k + 1) }}
        />
      )}
    </div>
  )
}
