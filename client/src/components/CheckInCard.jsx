import { useCallback, useEffect, useState } from 'react'
import { LogIn, Undo2, Loader2 } from 'lucide-react'
import { db } from '../lib/db.js'
import { toast } from './Toast.jsx'
import { shiftsForDate, toMinutes, formatMinutes, utcToSalon, salonNowMinutes } from '../utils/schedule.mjs'
import { SUGGEST_WAIT, suggestModeOf } from '../utils/waitTime.mjs'
import { buildFairDay } from '../utils/fairDay.js'
import { lineOrder } from '../utils/availability.mjs'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'

const REFRESH_MS = 30000

/**
 * Today page, when Admin → Nail techs → Staff recommendation is
 * "Accumulated wait time Minus service time":
 *   • the line — checked-in techs in turn order, live; the first free one is "Next"
 *   • a Check in button for each scheduled tech as they arrive
 * Deliberately shows no wait minutes (see utils/waitTime.mjs). "Next" here is for any
 * service; the walk-in checkout also skips techs who can't do the chosen service.
 */
export default function CheckInCard({ today }) {
  const { t } = useLanguage()
  const [state, setState] = useState(null) // { on, techs, dayLoad, cleanup }
  const [busyId, setBusyId] = useState(null)
  const [, setTick] = useState(0)            // re-render as time passes (wait times move)

  const load = useCallback(() => Promise.all([db.getSettings(), db.getTechs()])
    .then(async ([s, techs]) => {
      const on = suggestModeOf(s.tech_suggest_mode) === SUGGEST_WAIT
      if (!on) { setState({ on: false }); return }
      const dayLoad = await db.getDayLoad(today)
      setState({
        on: true, techs: techs.filter(x => x.is_active), dayLoad: { date: today, ...dayLoad },
        cleanup: Number(s.booking_cleanup_min ?? 5) || 0,
      })
    })
    .catch(() => setState(st => st ?? { on: false })), [today])

  // Live: reload every 30 s, when the tab comes back, and when bookings change
  useEffect(() => {
    load()
    const id = setInterval(() => { load(); setTick(n => n + 1) }, REFRESH_MS)
    const again = () => load()
    window.addEventListener('focus', again)
    window.addEventListener('booking-alerts-changed', again)
    return () => { clearInterval(id); window.removeEventListener('focus', again); window.removeEventListener('booking-alerts-changed', again) }
  }, [load])

  if (!state?.on) return null

  const { techs, dayLoad } = state
  const checkins = dayLoad.checkins ?? []
  const nowMin = salonNowMinutes()
  const day = buildFairDay({ dayLoad, date: today, techs, techServices: [], cleanup: state.cleanup })
  const line = day ? lineOrder(day, nowMin) : []
  const nextId = line.find(r => r.free)?.techId ?? null
  const inRowOf = id => checkins.find(c => c.tech_id === id)
  const shiftsOf = id => shiftsForDate(dayLoad.shiftData, id, today).shifts
  const techOf = id => techs.find(x => x.id === id)

  // In line = checked in. Not yet = scheduled today (or checked in on a day off), by start time.
  const inLine = line.filter(r => inRowOf(r.techId) && techOf(r.techId))
  const waiting = techs
    .filter(x => !inRowOf(x.id) && shiftsOf(x.id).length > 0)
    .sort((a, b) => toMinutes(shiftsOf(a.id)[0].start) - toMinutes(shiftsOf(b.id)[0].start) || a.name.localeCompare(b.name))

  async function act(tech, checkIn) {
    if (busyId) return
    if (!checkIn && !window.confirm(fill(t.rot_undoConfirm, { name: tech.name }))) return
    setBusyId(tech.id)
    try {
      if (checkIn) await db.checkInTech(tech.id, today)
      else await db.undoCheckIn(tech.id, today)
      await load()
    } catch (err) {
      toast(err.message || t.rot_saveFailed, 'error')
    }
    setBusyId(null)
  }

  const status = r => {
    if (r.techId === nextId) return <span className="text-sm font-bold text-white bg-green-600 rounded-full px-3 py-1">{t.rot_next}</span>
    if (r.busyUntil != null) {
      return <span className="text-xs font-medium text-amber-800 bg-amber-50 rounded-full px-2.5 py-1">
        {fill(r.busyKind === 'block' ? t.rot_onBreak : t.rot_withClient, { time: formatMinutes(r.busyUntil) })}
      </span>
    }
    if (r.bookedAt != null) {
      return <span className="text-xs font-medium text-blue-800 bg-blue-50 rounded-full px-2.5 py-1">{fill(t.rot_bookedAt, { time: formatMinutes(r.bookedAt) })}</span>
    }
    if (!r.onShift) return <span className="text-xs font-medium text-gray-500 bg-gray-100 rounded-full px-2.5 py-1">{t.rot_offShift}</span>
    return <span className="text-xs font-medium text-gray-600 bg-gray-100 rounded-full px-2.5 py-1">{t.rot_waiting}</span>
  }

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><LogIn size={16} className="text-pink-600" /> {t.rot_lineTitle}</h2>
      <p className="text-sm text-gray-500 mt-1 mb-4">{t.rot_lineDesc}</p>

      {inLine.length === 0 && waiting.length === 0 && (
        <p className="text-sm text-gray-400">{t.rot_noneScheduled}</p>
      )}

      {inLine.length > 0 && (
        <ol className="flex flex-col divide-y divide-gray-100 mb-2">
          {inLine.map((r, i) => {
            const tech = techOf(r.techId)
            const row = inRowOf(r.techId)
            return (
              <li key={r.techId} className={`flex items-center gap-3 py-2.5 ${r.techId === nextId ? 'bg-green-50 -mx-2 px-2 rounded-lg' : ''}`}>
                <span className="w-6 text-center text-sm font-semibold text-gray-400">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 truncate">{tech.name}</p>
                  <p className="text-xs text-gray-500">{fill(t.rot_inAt, { time: formatMinutes(utcToSalon(row.checked_in_at).minutes) })}</p>
                </div>
                {status(r)}
                <button type="button" onClick={() => act(tech, false)} disabled={!!busyId} title={t.rot_undo} aria-label={`${t.rot_undo}: ${tech.name}`}
                  className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-40"><Undo2 size={16} /></button>
              </li>
            )
          })}
        </ol>
      )}

      {waiting.length > 0 && (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mt-3 mb-1">{t.rot_notIn}</p>
          <div className="flex flex-col divide-y divide-gray-100">
            {waiting.map(tech => (
              <div key={tech.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 truncate">{tech.name}</p>
                  <p className="text-xs text-gray-500">{shiftsOf(tech.id).map(s => `${formatMinutes(toMinutes(s.start))}–${formatMinutes(toMinutes(s.end))}`).join(', ')}</p>
                </div>
                <button type="button" onClick={() => act(tech, true)} disabled={!!busyId}
                  className="min-h-11 min-w-28 flex items-center justify-center gap-1.5 rounded-lg bg-pink-600 px-4 text-sm font-semibold text-white hover:bg-pink-700 disabled:opacity-50">
                  {busyId === tech.id ? <Loader2 size={15} className="animate-spin" /> : <LogIn size={15} />} {t.rot_checkIn}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
