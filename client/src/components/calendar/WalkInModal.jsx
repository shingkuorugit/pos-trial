import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, Scale, Clock } from 'lucide-react'
import { db } from '../../lib/db.js'
import { fmt } from '../../utils/calculations.js'
import { formatMinutes, formatDuration, salonToUtc, salonNowMinutes, techColor } from '../../utils/schedule.mjs'
import { techsForWalkIn } from '../../utils/availability.mjs'
import { buildFairDay } from '../../utils/fairDay.js'
import SearchableSelect from '../SearchableSelect.jsx'
import { nameCase } from '../../utils/textCase.mjs'

/**
 * "Who can take a walk-in right now?" — pick a service, see every tech's
 * situation (fair-share pick first), tap to book them now or at their next free time.
 */
export default function WalkInModal({ t, today, techs, services, techServices, cleanup, onBooked, onClose }) {
  const [serviceId, setServiceId] = useState('')
  const [name, setName] = useState('')
  const [dayLoad, setDayLoad] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(null) // techId being booked
  const [nowMin] = useState(() => Math.floor(salonNowMinutes() / 5) * 5)

  useEffect(() => {
    let cancelled = false
    db.getDayLoad(today).then(d => { if (!cancelled) setDayLoad({ date: today, ...d }) }).catch(err => setError(err.message))
    return () => { cancelled = true }
  }, [today])

  const svc = services.find(s => s.id === serviceId)
  const duration = svc?.duration_min ?? 30
  const day = useMemo(() => buildFairDay({ dayLoad, date: today, techs, techServices, cleanup }), [dayLoad, today, techs, techServices, cleanup])
  const rows = useMemo(
    () => (day && svc ? techsForWalkIn(day, { serviceId: svc.id, start: nowMin, end: nowMin + duration }) : []),
    [day, svc, nowMin, duration],
  )
  const anyFree = rows.some(r => r.free)
  const anySoon = rows.some(r => r.nextFree != null)
  const techName = id => techs.find(x => x.id === id)?.name ?? '—'

  async function book(techId, startMin) {
    setSaving(techId); setError('')
    try {
      const price = svc.price > 0 ? Number(svc.price) : 0
      const row = await db.createAppointment(
        {
          client_id: null, customer_name: name.trim() || 'Walk-in', customer_phone: '', customer_email: null,
          source: 'walk_in', status: startMin <= nowMin ? 'arrived' : 'booked', total_price: price,
        },
        [{
          guest_index: 0, guest_name: null, service_id: svc.id, service_name: svc.name, tech_id: techId, tech_requested: false,
          start_at: salonToUtc(today, startMin).toISOString(), end_at: salonToUtc(today, startMin + duration).toISOString(), price,
        }],
      )
      onBooked(row.id)
    } catch (err) {
      setError(err.code === 'OVERLAP' ? t.cal_overlapMsg : err.message)
      setSaving(null)
    }
  }

  const reasonText = r => ({ busy: t.wi_busy, short: t.wi_short, off: t.wi_off, untrained: t.wi_untrained })[r.reason] ?? ''

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-bold text-gray-900">{t.wi_title}</h2>
            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5"><Clock size={12} /> {t.wi_now.replace('{t}', formatMinutes(nowMin))}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={20} /></button>
        </div>

        <div className="px-5 py-4 flex flex-col gap-3 border-b border-gray-100">
          <SearchableSelect value={serviceId} onChange={setServiceId} placeholder={t.cal_service}
            options={services.map(s => ({ id: s.id, label: `${s.name} — ${formatDuration(s.duration_min ?? 30)}${s.price > 0 ? ` · ${fmt(s.price)}` : ''}` }))} />
          <input value={name} onChange={e => setName(nameCase(e.target.value))} placeholder={t.wi_name}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>}
          {!svc && <p className="text-sm text-gray-500 text-center py-6">{t.wi_pickService}</p>}
          {svc && !day && <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>}
          {svc && day && (
            <div className="flex flex-col gap-2">
              {!anyFree && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{anySoon ? t.wi_noneFree : t.wi_noneAtAll}</p>}
              {rows.map((r, i) => {
                const tech = techs.find(x => x.id === r.techId)
                const muted = !r.free && r.nextFree == null
                return (
                  <div key={r.techId} className={`flex items-center gap-3 rounded-xl border p-3 ${r.free && i === 0 ? 'border-pink-400 bg-pink-50' : 'border-gray-200'} ${muted ? 'opacity-50' : ''}`}>
                    <span className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-gray-800 shrink-0" style={{ background: techColor(tech) }}>
                      {techName(r.techId).slice(0, 1).toUpperCase()}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                        {techName(r.techId)}
                        {r.free && i === 0 && <span className="flex items-center gap-1 text-[11px] font-semibold text-pink-700 bg-white border border-pink-200 rounded-full px-1.5 py-0.5"><Scale size={10} /> {t.wi_fair}</span>}
                      </p>
                      <p className="text-xs text-gray-500">
                        {r.free
                          ? t.wi_freeUntil.replace('{t}', formatMinutes(r.freeUntil))
                          : reasonText(r)}
                      </p>
                    </div>
                    {r.free && (
                      <button disabled={!!saving} onClick={() => book(r.techId, nowMin)}
                        className="bg-pink-600 text-white rounded-lg px-3 py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50 flex items-center gap-1">
                        {saving === r.techId && <Loader2 size={14} className="animate-spin" />} {t.wi_startNow}
                      </button>
                    )}
                    {!r.free && r.nextFree != null && (
                      <button disabled={!!saving} onClick={() => book(r.techId, r.nextFree)}
                        className="border border-pink-300 text-pink-700 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-pink-50 disabled:opacity-50 flex items-center gap-1">
                        {saving === r.techId && <Loader2 size={14} className="animate-spin" />} {t.wi_bookAt.replace('{t}', formatMinutes(r.nextFree))}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
