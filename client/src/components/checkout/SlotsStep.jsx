import { useEffect, useMemo, useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { stepSizes } from '../../utils/viewSize.mjs'
import { torontoToday } from '../../utils/calculations.js'
import { salonNowMinutes, formatMinutes } from '../../utils/schedule.mjs'
import { buildFairDay } from '../../utils/fairDay.js'
import { dateOptions, dayLabel, guestsFromCart, qualifiedRows, slotStarts, STAFF_OVERRUN_MIN } from '../../utils/bookLater.mjs'

const SLOT_GRID = {
  list: 'grid gap-2 grid-cols-3',
  small: 'grid gap-2 grid-cols-[repeat(auto-fill,minmax(6rem,1fr))]',
  medium: 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]',
  large: 'grid gap-4 grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]',
}

/**
 * "Book a time": the days ahead as buttons, then every start time when all the techs in the
 * cart are free (same engine as online booking). Tapping a time calls onPick(date, minutes).
 */
export default function SlotsStep({ view = 'medium', cart, data, onPick, refreshKey = 0, any = false, onAny = null }) {
  const { t, lang } = useLanguage()
  const z = stepSizes(view)
  const today = torontoToday()
  const dates = useMemo(() => dateOptions(today, 7), [today])
  const [date, setDate] = useState(today)
  const [loaded, setLoaded] = useState(null)   // { date, key, ...dayLoad } or { date, key, error }

  useEffect(() => {
    let alive = true
    db.getDayLoad(date)
      .then(d => { if (alive) setLoaded({ date, key: refreshKey, ...d }) })
      .catch(e => { if (alive) setLoaded({ date, key: refreshKey, error: e.message || String(e) }) })
    return () => { alive = false }
  }, [date, refreshKey])
  const fresh = loaded && loaded.date === date && loaded.key === refreshKey ? loaded : null   // still loading when null
  const dayLoad = fresh && !fresh.error ? fresh : null
  const err = fresh?.error ?? ''

  const cleanup = Number.isFinite(Number(data.settings.booking_cleanup_min)) && data.settings.booking_cleanup_min !== undefined ? Number(data.settings.booking_cleanup_min) : 5
  const interval = Number(data.settings.booking_slot_interval_min) || 15
  const guests = useMemo(() => guestsFromCart({ cart, services: data.services, any }), [cart, data.services, any])
  const starts = useMemo(() => {
    if (!dayLoad) return null
    const rows = qualifiedRows(data.techs, data.techServices, data.services)
    const day = buildFairDay({ dayLoad, date, techs: data.techs, techServices: rows, cleanup, overrun: STAFF_OVERRUN_MIN })
    const earliest = date === today ? Math.ceil(salonNowMinutes() / 5) * 5 : 0
    return slotStarts({ day, guests, earliest, interval })
  }, [dayLoad, date, today, data.techs, data.techServices, data.services, guests, cleanup, interval])


  const locale = lang === 'vi' ? 'vi-VN' : 'en-CA'
  const label = d => dayLabel(d, { today, locale, todayWord: t.wk_today, tomorrowWord: t.wk_tomorrow })
  const techNames = [...new Set(cart.lines.map(l => data.techs.find(x => x.id === l.techId)?.name).filter(Boolean))]
  const minutes = guests.reduce((m, g) => Math.max(m, g.lines.reduce((s, l) => s + l.duration, 0)), 0)

  return (
    <div className={`flex flex-col ${z.gap}`}>
      {onAny && (
        <button type="button" onClick={() => onAny(!any)} aria-pressed={any}
          className={`${z.btn} rounded-2xl border-2 px-4 font-bold select-none flex items-center justify-center gap-2 ${any ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100 active:bg-indigo-100'}`}>
          {any ? t.wk_anyOn : t.wk_anyOff}
        </button>
      )}
      <p className="text-lg text-gray-600">{(any ? t.wk_slotsForAny : t.wk_slotsFor).replace('{min}', minutes).replace('{techs}', techNames.join(', '))}</p>
      <div className={`flex gap-2 overflow-x-auto pb-1`}>
        {dates.map(d => (
          <button key={d} type="button" onClick={() => setDate(d)} aria-pressed={date === d}
            className={`${z.btn} shrink-0 rounded-2xl border-2 px-4 font-bold select-none ${date === d ? 'border-pink-600 bg-pink-600 text-white' : 'border-gray-200 bg-white text-gray-800 hover:bg-pink-50 active:bg-pink-50'}`}>
            {label(d)}
          </button>
        ))}
      </div>
      {err && <p className="text-lg font-semibold text-red-600">{err}</p>}
      {!err && starts === null && <p className="text-xl text-gray-400">{t.wk_loadingTimes}</p>}
      {starts && starts.length === 0 && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-xl font-semibold text-amber-900">{t.wk_noSlots}</p>}
      {starts && starts.length > 0 && (
        <div className={SLOT_GRID[view] ?? SLOT_GRID.medium}>
          {starts.map(m => (
            <button key={m} type="button" onClick={() => onPick(date, m)}
              className={`${z.btn} rounded-2xl border-2 border-green-300 bg-green-50 font-bold text-green-900 select-none hover:bg-green-100 active:bg-green-100`}>
              {formatMinutes(m)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
