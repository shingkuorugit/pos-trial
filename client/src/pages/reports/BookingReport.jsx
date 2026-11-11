import { useEffect, useMemo, useState } from 'react'
import { Globe, Store, Footprints, Download, Loader2 } from 'lucide-react'
import { db } from '../../lib/db.js'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { addDays, mondayOf, salonToUtc, formatMinutes, WEEKDAYS } from '../../utils/schedule.mjs'
import { computeBookingReport } from '../../utils/bookingReport.js'
import ColumnChart from '../../components/reports/ColumnChart.jsx'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

function presets(today) {
  const monthStart = today.slice(0, 8) + '01'
  return [
    ['This week', mondayOf(today), addDays(mondayOf(today), 6)],
    ['Last 7 days', addDays(today, -6), today],
    ['Last 30 days', addDays(today, -29), today],
    ['This month', monthStart, today],
    ['Next 7 days', today, addDays(today, 6)],
  ]
}

const pct = v => (v == null ? '—' : `${Math.round(v * 100)}%`)

function Stat({ label, value, note }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1 tabular-nums">{value}</p>
      {note && <p className="text-xs text-gray-400 mt-0.5">{note}</p>}
    </div>
  )
}

export default function BookingReport() {
  const today = torontoToday()
  const [range, setRange] = useState({ from: addDays(today, -29), to: today })
  const [techs, setTechs] = useState([])
  const [appts, setAppts] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { db.getTechs().then(setTechs) }, [])

  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to) return
    let cancelled = false
    db.getAppointmentsForReport(salonToUtc(range.from, 0).toISOString(), salonToUtc(addDays(range.to, 1), 0).toISOString())
      .then(a => { if (!cancelled) { setAppts(a); setError('') } })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true; setAppts(null) }
  }, [range])

  const r = useMemo(() => (appts ? computeBookingReport(appts, techs, range.from, range.to) : null), [appts, techs, range])

  const hourData = useMemo(() => {
    if (!r) return []
    const used = r.byHour.map((n, h) => (n > 0 ? h : null)).filter(h => h != null)
    const lo = Math.min(9, ...used)
    const hi = Math.max(19, ...used)
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map(h => ({
      key: h, label: formatMinutes(h * 60).replace(':00', ''), detail: `${formatMinutes(h * 60)} – ${formatMinutes((h + 1) * 60)}`, value: r.byHour[h],
    }))
  }, [r])

  function exportCsv() {
    const rows = [
      ['Booking report', `${range.from} to ${range.to}`],
      [],
      ['Total bookings', r.total], ['Online', r.bySource.online], ['Staff', r.bySource.staff], ['Walk-in', r.bySource.walk_in],
      ['Completed', r.completed], ['No-shows', r.noShow], ['Cancelled', r.cancelled], ['Cancelled by client', r.cancelledByClient],
      ['No-show rate', pct(r.noShowRate)], ['Cancellation rate', pct(r.cancelRate)],
      ['Average booking value', r.avgValue?.toFixed(2) ?? ''], ['Avg days booked ahead (online)', r.avgLeadDays?.toFixed(1) ?? ''],
      [],
      ['Day', 'Bookings'], ...WEEKDAYS.map((d, i) => [d.long, r.byWeekday[i]]),
      [],
      ['Start hour', 'Bookings'], ...hourData.map(h => [h.detail, h.value]),
      [],
      ['Tech', 'Services', 'Completed', 'No-shows', 'Requested', 'Online', 'Booked value'],
      ...r.techs.map(t => [t.name, t.services, t.completed, t.noShow, t.requested, t.online, t.value.toFixed(2)]),
      [],
      ['Service', 'Times booked', 'Online', 'Booked value'],
      ...r.services.map(s => [s.name, s.count, s.online, s.value.toFixed(2)]),
    ]
    const csv = rows.map(row => row.map(c => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `booking_report_${range.from}_to_${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Filters — one row */}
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
        {r && (
          <button type="button" onClick={exportCsv} className="ml-auto flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50">
            <Download size={15} /> Export CSV
          </button>
        )}
      </div>

      {range.from > range.to && <p className="text-sm text-red-600">The start date is after the end date.</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      {!r && !error && range.from <= range.to && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-400"><Loader2 size={16} className="animate-spin" /> Loading…</div>
      )}

      {r && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Stat label="Bookings" value={r.total} note={r.upcoming ? `${r.upcoming} still upcoming` : null} />
            <Stat label="Booked online" value={pct(r.total ? r.bySource.online / r.total : null)} note={`${r.bySource.online} of ${r.total}`} />
            <Stat label="No-show rate" value={pct(r.noShowRate)} note={`${r.noShow} no-show${r.noShow === 1 ? '' : 's'} · ${r.completed} completed`} />
            <Stat label="Cancellation rate" value={pct(r.cancelRate)} note={`${r.cancelled} cancelled · ${r.cancelledByClient} by client`} />
            <Stat label="Average booking" value={r.avgValue == null ? '—' : fmt(r.avgValue)} note="Before tax, TBD prices excluded" />
            <Stat label="Booked value" value={fmt(r.bookedValue)} note="Not counting cancellations" />
            <Stat label="Booked ahead (online)" value={r.avgLeadDays == null ? '—' : `${r.avgLeadDays.toFixed(1)} days`} note="Average" />
            <Stat label="Waiting for approval" value={r.pending} />
          </div>

          {/* Source split */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-gray-900 mb-3">How clients booked</h3>
            <div className="flex flex-col gap-2.5">
              {[
                ['Online', r.bySource.online, Globe],
                ['By staff (phone / in person)', r.bySource.staff, Store],
                ['Walk-in', r.bySource.walk_in, Footprints],
              ].map(([label, n, Icon]) => (
                <div key={label} className="flex items-center gap-3 text-sm">
                  <span className="w-48 shrink-0 flex items-center gap-1.5 text-gray-700"><Icon size={14} className="text-gray-400" /> {label}</span>
                  <div className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${r.total ? (n / r.total) * 100 : 0}%`, background: '#db2777' }} />
                  </div>
                  <span className="w-16 text-right tabular-nums text-gray-900 font-medium">{n} <span className="text-gray-400 font-normal">· {pct(r.total ? n / r.total : null)}</span></span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ColumnChart
              title="Busiest days"
              subtitle="Bookings by day of the week, not counting cancellations"
              data={WEEKDAYS.map((d, i) => ({ key: d.day, label: d.short, detail: d.long, value: r.byWeekday[i] }))}
            />
            <ColumnChart
              title="Busiest start times"
              subtitle="Bookings by the hour they start"
              data={hourData}
            />
          </div>

          {/* Per tech */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3">
              <h3 className="font-semibold text-gray-900">By team member</h3>
              <p className="text-xs text-gray-500 mt-0.5">Counted per service. Requested = the client asked for this tech by name.</p>
            </div>
            {r.techs.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">No bookings in this period</p> : (
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Team member</th>
                    <th className="text-right font-medium px-3 py-2">Services</th>
                    <th className="text-right font-medium px-3 py-2">Completed</th>
                    <th className="text-right font-medium px-3 py-2">No-shows</th>
                    <th className="text-right font-medium px-3 py-2">Requested</th>
                    <th className="text-right font-medium px-3 py-2">Online</th>
                    <th className="text-right font-medium px-5 py-2">Booked value</th>
                  </tr>
                </thead>
                <tbody>
                  {r.techs.map(t => (
                    <tr key={t.id} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 font-medium text-gray-900">{t.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.services}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.completed}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.noShow}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.requested} <span className="text-gray-400">· {pct(t.services ? t.requested / t.services : null)}</span></td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.online}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{fmt(t.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Services */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <div className="px-5 pt-5 pb-3">
              <h3 className="font-semibold text-gray-900">Most booked services</h3>
            </div>
            {r.services.length === 0 ? <p className="px-5 pb-5 text-sm text-gray-400">No bookings in this period</p> : (
              <table className="w-full text-sm min-w-[420px]">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100 bg-gray-50">
                    <th className="text-left font-medium px-5 py-2">Service</th>
                    <th className="text-right font-medium px-3 py-2">Times booked</th>
                    <th className="text-right font-medium px-3 py-2">Online</th>
                    <th className="text-right font-medium px-5 py-2">Booked value</th>
                  </tr>
                </thead>
                <tbody>
                  {r.services.slice(0, 15).map(s => (
                    <tr key={s.name} className="border-b border-gray-50 last:border-0">
                      <td className="px-5 py-2 text-gray-900">{s.name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.count}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.online}</td>
                      <td className="px-5 py-2 text-right tabular-nums">{s.value > 0 ? fmt(s.value) : 'TBD'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
