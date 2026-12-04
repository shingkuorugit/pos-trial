import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ShieldAlert, Receipt } from 'lucide-react'
import { db } from '../lib/db.js'
import { useWalkinOn } from '../hooks/useWalkin.js'
import { fmt } from '../utils/calculations.js'
import { addDays, salonToUtc, utcToSalon, formatMinutes } from '../utils/schedule.mjs'
import { STATUS_STYLE, totalLabel } from '../utils/calendar.js'

const OPEN = ['pending', 'booked', 'arrived', 'started']

/**
 * Daily Close helper: appointments on this date that were never checked out
 * (so their money isn't in the totals yet), plus — for the owner — staff
 * actions flagged for review that day.
 */
export default function EndOfDayCheck({ t, date, isOwner }) {
  const walkinOn = useWalkinOn() === true
  const [state, setState] = useState(null) // { open: [], flagged: number|null }

  useEffect(() => {
    let cancelled = false
    const fromIso = salonToUtc(date, 0).toISOString()
    const toIso = salonToUtc(addDays(date, 1), 0).toISOString()
    Promise.all([
      db.getCalendarData(fromIso, toIso),
      isOwner ? db.getActivity(fromIso, toIso, { flaggedOnly: true }).catch(() => ({ rows: [], missing: true })) : null,
    ]).then(([cal, act]) => {
      if (cancelled) return
      const open = cal.appointments
        .filter(a => OPEN.includes(a.status) && a.items.some(it => utcToSalon(it.start_at).date === date))
        .sort((a, b) => a.items[0].start_at.localeCompare(b.items[0].start_at))
      setState({ open, flagged: act && !act.missing ? act.rows.length : null })
    }).catch(() => { if (!cancelled) setState({ open: [], flagged: null }) })
    return () => { cancelled = true }
  }, [date, isOwner])

  if (!state) return null
  const { open, flagged } = state

  return (
    <div className="flex flex-col gap-3 mb-6">
      {open.length > 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <p className="font-semibold text-amber-900 flex items-center gap-2">
            <AlertTriangle size={16} /> {t.eod_open.replace('{n}', open.length)}
          </p>
          <p className="text-xs text-amber-800 mt-0.5 mb-3">{t.eod_openHint}</p>
          <div className="flex flex-col divide-y divide-amber-100 bg-white rounded-lg border border-amber-100">
            {open.map(a => {
              const s = utcToSalon(a.items[0].start_at)
              const style = STATUS_STYLE[a.status] ?? STATUS_STYLE.booked
              return (
                <div key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="w-16 shrink-0 font-medium text-gray-700">{formatMinutes(s.minutes)}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-gray-900 truncate">{a.customer_name}</p>
                    <p className="text-xs text-gray-500 truncate">{a.items.map(it => it.service_name).join(', ')} · {totalLabel(a.items, fmt)}</p>
                  </div>
                  <span className="hidden sm:inline text-[11px] font-semibold rounded-full px-2 py-0.5 border" style={{ borderColor: style.border, color: style.text }}>
                    {t[`cal_status_${a.status}`] ?? a.status}
                  </span>
                  <Link to={`/calendar?date=${date}&appt=${a.id}`} className="text-xs text-gray-600 hover:underline">{t.eod_open_btn}</Link>
                  {a.status !== 'pending' && (
                    <Link to={`${walkinOn ? '/checkout' : '/slips/new'}?appointment=${a.id}`}
                      className="flex items-center gap-1 bg-pink-600 text-white rounded-lg px-2.5 py-1 text-xs font-semibold hover:bg-pink-700">
                      <Receipt size={12} /> {t.eod_checkout}
                    </Link>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm text-green-800 flex items-center gap-2">
          <CheckCircle2 size={16} /> {t.eod_allDone}
        </div>
      )}

      {flagged > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span className="flex-1">{t.eod_flagged.replace('{n}', flagged)}</span>
          <Link to={`/activity?from=${date}&to=${date}&flagged=1`} className="font-semibold hover:underline">{t.eod_review}</Link>
        </div>
      )}
    </div>
  )
}
