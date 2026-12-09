import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { db } from '../../lib/db.js'
import { torontoToday } from '../../utils/calculations.js'
import { addDays, mondayOf, salonToUtc, utcToSalon, formatMinutes } from '../../utils/schedule.mjs'
import { computeBookingReport } from '../../utils/bookingReport.js'
import { summarizeEarly } from '../../utils/earlyFinishReport.mjs'
import { visitRows, summarizeVisits } from '../../utils/visitTimes.mjs'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

function presets(today) {
  return [
    ['This week', mondayOf(today), addDays(mondayOf(today), 6)],
    ['Last 7 days', addDays(today, -6), today],
    ['Last 30 days', addDays(today, -29), today],
    ['This month', today.slice(0, 8) + '01', today],
  ]
}

const pct = v => (v == null ? '—' : `${Math.round(v * 100)}%`)
const min1 = v => `${Math.round(v * 10) / 10} min`
const timeOf = iso => formatMinutes(utcToSalon(new Date(iso)).minutes)

function Stat({ label, value, note }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1 tabular-nums">{value}</p>
      {note && <p className="text-xs text-gray-400 mt-0.5">{note}</p>}
    </div>
  )
}

/**
 * Reports → Service times (owner only): how long customers wait, how late visits start and how long they really take
 * (Arrived / Start / Finish buttons, migrations 060–061), plus every early finish (059). Helps the owner spot problems with
 * onboarding customers and the customer experience.
 */
export default function EarlyFinishReport() {
  const today = torontoToday()
  const [range, setRange] = useState({ from: addDays(today, -29), to: today })
  const [techs, setTechs] = useState([])
  const [rows, setRows] = useState(null)
  const [completed, setCompleted] = useState(new Map())
  const [visits, setVisits] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { db.getTechs().then(setTechs) }, [])

  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to) return
    let cancelled = false
    Promise.all([
      db.getEarlyFinishes(range.from, range.to),
      db.getVisitTimes(range.from, range.to),
      db.getAppointmentsForReport(salonToUtc(range.from, 0).toISOString(), salonToUtc(addDays(range.to, 1), 0).toISOString()),
    ]).then(([early, vt, appts]) => {
      if (cancelled) return
      const r = computeBookingReport(appts, techs, range.from, range.to)
      setCompleted(new Map(r.techs.map(t => [t.id, t.completed])))
      setVisits(vt); setRows(early); setError('')
    }).catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true; setRows(null); setVisits(null) }
  }, [range, techs])

  const s = useMemo(() => (rows ? summarizeEarly(rows, techs, completed) : null), [rows, techs, completed])
  const v = useMemo(() => (visits ? summarizeVisits(visitRows(visits, utcToSalon), techs) : null), [visits, techs])
  const nameOf = id => techs.find(t => t.id === id)?.name ?? '—'

  return (
    <div className="flex flex-col gap-5">
      <div className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">From</label>
          <input type="date" value={range.from} onChange={e => setRange(x => ({ ...x, from: e.target.value }))} className={INPUT} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">To</label>
          <input type="date" value={range.to} onChange={e => setRange(x => ({ ...x, to: e.target.value }))} className={INPUT} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets(today).map(([label, from, to]) => (
            <button key={label} type="button" onClick={() => setRange({ from, to })}
              className={`px-3 py-2 rounded-lg text-xs font-medium border ${range.from === from && range.to === to ? 'bg-pink-600 border-pink-600 text-white' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <p className="text-sm text-gray-600">
        How customers move through the salon: <b>Arrived</b> (waiting), <b>Start</b> (the tech began) and <b>Finish</b> (the tech is done), then paid.
        Long waits or late starts point to problems with onboarding customers; visits that run over (or finish early) show how long services really take.
        Only visits where someone pressed <b>Start</b> are counted; times nobody marked are not guessed.
      </p>

      {range.from > range.to && <p className="text-sm text-red-600">The start date is after the end date.</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      {!s && !error && range.from <= range.to && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-400"><Loader2 size={16} className="animate-spin" /> Loading…</div>
      )}

      {s && v && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Stat label="Visits measured" value={v.all.visits} note="Start was pressed" />
            <Stat label="Average wait" value={v.all.avgWait == null ? '—' : min1(v.all.avgWait)} note={v.all.waitCount ? `Arrived to Start · longest ${min1(v.all.maxWait)} · ${v.all.waitCount} visits` : 'Press Arrived to measure this'} />
            <Stat label="Started late" value={v.all.visits ? `${v.all.lateCount} of ${v.all.visits}` : '—'} note={v.all.avgDelay == null ? null : `More than 5 min after the booked time · average delay ${min1(v.all.avgDelay)}`} />
            <Stat label="Ran over" value={v.all.lengthCount ? `${v.all.overCount} of ${v.all.lengthCount}` : '—'} note={v.all.avgOver == null ? null : `More than 5 min over the booked length · average ${v.all.avgOver > 0 ? '+' : ''}${min1(v.all.avgOver)}`} />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3">
              <h3 className="font-semibold text-gray-900">Customer flow by team member</h3>
              <p className="text-xs text-gray-500 mt-0.5">Wait and late starts belong to the whole visit, so a visit with two techs counts for both of them.</p>
            </div>
            {v.byTech.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">No visits with a Start time in this period</p> : (
              <table className="w-full text-sm min-w-[620px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Team member</th>
                    <th className="text-right font-medium px-3 py-2">Visits</th>
                    <th className="text-right font-medium px-3 py-2">Average wait</th>
                    <th className="text-right font-medium px-3 py-2">Started late</th>
                    <th className="text-right font-medium px-3 py-2">Average delay</th>
                    <th className="text-right font-medium px-3 py-2">Ran over</th>
                    <th className="text-right font-medium px-5 py-2">Average vs booked</th>
                  </tr>
                </thead>
                <tbody>
                  {v.byTech.map(t => (
                    <tr key={t.id} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 font-medium text-gray-900">{t.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.visits}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.avgWait == null ? '—' : min1(t.avgWait)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.lateCount}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.avgDelay == null ? '—' : min1(t.avgDelay)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.overCount}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{t.avgOver == null ? '—' : `${t.avgOver > 0 ? '+' : ''}${min1(t.avgOver)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3">
              <h3 className="font-semibold text-gray-900">By hour of the booked start</h3>
              <p className="text-xs text-gray-500 mt-0.5">Busy hours with long waits or late starts show where customers are not being looked after quickly enough.</p>
            </div>
            {v.byHour.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">No visits with a Start time in this period</p> : (
              <table className="w-full text-sm min-w-[460px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Hour</th>
                    <th className="text-right font-medium px-3 py-2">Visits</th>
                    <th className="text-right font-medium px-3 py-2">Average wait</th>
                    <th className="text-right font-medium px-3 py-2">Started late</th>
                    <th className="text-right font-medium px-5 py-2">Average delay</th>
                  </tr>
                </thead>
                <tbody>
                  {v.byHour.map(h => (
                    <tr key={h.hour} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 font-medium text-gray-900">{formatMinutes(h.hour * 60)}–{formatMinutes((h.hour + 1) * 60)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.visits}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.avgWait == null ? '—' : min1(h.avgWait)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.lateCount}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{h.avgDelay == null ? '—' : min1(h.avgDelay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <h2 className="text-lg font-semibold text-gray-900 mt-2">Early finishes</h2>
          <p className="text-sm text-gray-600 -mt-3">
            Services that ended before their booked time: when someone pressed <b>Finish</b> on the In progress list, or when the customer was checked out
            5 or more minutes early. A tech who often finishes early may be rushing services. Finishing early gives no extra turn priority.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <Stat label="Early finishes" value={s.total} />
            <Stat label="Minutes saved" value={s.minutes} note="Added up over every early finish" />
            <Stat label="Average" value={s.total ? min1(s.avg) : '—'} note="Minutes early per finish" />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3">
              <h3 className="font-semibold text-gray-900">By team member</h3>
              <p className="text-xs text-gray-500 mt-0.5">Share = early finishes out of the services that tech completed in this period.</p>
            </div>
            {s.byTech.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">No early finishes in this period</p> : (
              <table className="w-full text-sm min-w-[620px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Team member</th>
                    <th className="text-right font-medium px-3 py-2">Early finishes</th>
                    <th className="text-right font-medium px-3 py-2">Share of services</th>
                    <th className="text-right font-medium px-3 py-2">Tech finished</th>
                    <th className="text-right font-medium px-3 py-2">At checkout</th>
                    <th className="text-right font-medium px-3 py-2">Minutes saved</th>
                    <th className="text-right font-medium px-3 py-2">Average</th>
                    <th className="text-right font-medium px-5 py-2">Longest</th>
                  </tr>
                </thead>
                <tbody>
                  {s.byTech.map(t => (
                    <tr key={t.id} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 font-medium text-gray-900">{t.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.count}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pct(t.share)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.button}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.checkout}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.minutes}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{min1(t.avg)}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{t.max} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3"><h3 className="font-semibold text-gray-900">Every early finish</h3></div>
            {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">Nothing in this period</p> : (
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Date</th>
                    <th className="text-left font-medium px-3 py-2">Team member</th>
                    <th className="text-left font-medium px-3 py-2">Customer / services</th>
                    <th className="text-right font-medium px-3 py-2">Booked</th>
                    <th className="text-right font-medium px-3 py-2">Finished</th>
                    <th className="text-right font-medium px-3 py-2">Early</th>
                    <th className="text-left font-medium px-5 py-2">How</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 200).map(r => (
                    <tr key={r.id} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 tabular-nums">{r.day}</td>
                      <td className="px-3 py-2 font-medium text-gray-900">{nameOf(r.tech_id)}</td>
                      <td className="px-3 py-2">{r.customer_name || 'Walk-in'} <span className="text-gray-400">· {r.service_names}</span></td>
                      <td className="px-3 py-2 text-right tabular-nums">{timeOf(r.planned_start)}–{timeOf(r.planned_end)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{timeOf(r.finished_at)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.minutes_early} min</td>
                      <td className="px-5 py-2 text-gray-500">{r.source === 'checkout' ? 'At checkout' : 'Tech finished'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {rows.length > 200 && <p className="px-5 py-3 text-xs text-gray-400">Showing the latest 200 of {rows.length}.</p>}
          </div>
        </>
      )}
    </div>
  )
}
