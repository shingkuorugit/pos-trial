import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, BellRing, Trash2, RefreshCw } from 'lucide-react'
import { db } from '../../lib/db.js'
import PhoneField from '../PhoneField.jsx'
import { addDays } from '../../utils/schedule.mjs'
import { describeWindow } from '../../utils/waitlist.mjs'
import { isAddonCategory } from '../../utils/serviceOrder.mjs'
import { nameCase, emailCase } from '../../utils/textCase.mjs'
import { toast } from '../Toast.jsx'

const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
const TIMES = [['any', 0, 1440], ['morning', 0, 720], ['afternoon', 720, 1020], ['evening', 1020, 1440]]

/** Calendar → Waitlist (front desk): who is waiting for a time, add someone by hand, check for openings now. */
export default function WaitlistModal({ t, today, lastDate, techs, services, techServices, onClose }) {
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [svcIds, setSvcIds] = useState([])
  const [techId, setTechId] = useState('')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(addDays(today, 13))
  const [days, setDays] = useState([])
  const [time, setTime] = useState('any')
  const [c, setC] = useState({ firstName: '', lastName: '', phone: '', email: '' })

  useEffect(() => {
    let alive = true
    db.getWaitlist().then(r => { if (alive) setData(r) }).catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [tick])
  const reload = () => setTick(n => n + 1)

  const mains = useMemo(() => services.filter(s => s.is_active !== false && !isAddonCategory(s.category)), [services])
  const svcName = id => services.find(s => s.id === id)?.name ?? '—'
  const techOptions = useMemo(() => techs.filter(x => svcIds.every(id => {
    const rows = techServices.filter(ts => ts.service_id === id)
    return rows.length === 0 || rows.some(ts => ts.tech_id === x.id)
  })), [techs, techServices, svcIds])
  const waiting = (data?.list ?? []).filter(e => e.status === 'waiting')
  const booked = (data?.list ?? []).filter(e => e.status === 'booked').slice(0, 10)

  async function add(e) {
    e.preventDefault()
    if (!svcIds.length) { setError(t.wl_pickService); return }
    setBusy(true); setError('')
    const win = TIMES.find(x => x[0] === time)
    try {
      await db.waitlistStaff('waitlist-add', {
        lines: svcIds.map(id => ({ serviceId: id, techId: techId || null })),
        customer: c, dateFrom: from, dateTo: to, days, startMin: win[1], endMin: win[2],
      })
      toast(t.wl_added)
      setAdding(false); setSvcIds([]); setTechId(''); setC({ firstName: '', lastName: '', phone: '', email: '' }); reload()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  async function remove(id) {
    try { await db.waitlistStaff('waitlist-remove', { id }); reload() } catch (err) { toast(err.message, 'error') }
  }
  async function check() {
    setBusy(true)
    try {
      const r = await db.waitlistStaff('waitlist-kick', {})
      toast(r.sent ? t.wl_checkedSent.replace('{n}', r.sent) : t.wl_checkedNone)
      reload()
    } catch (err) { toast(err.message, 'error') }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start sm:items-center justify-center p-3 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl my-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><BellRing size={18} className="text-pink-600" /> {t.wl_title}</h2>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="p-4 flex flex-col gap-4">
          <p className="text-sm text-gray-500">{t.wl_intro}</p>
          {data && !data.migrated && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{t.wl_needMigration}</p>}
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAdding(a => !a)} className="bg-pink-600 text-white rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-pink-700">{t.wl_add}</button>
            <button type="button" onClick={check} disabled={busy || !waiting.length} className="inline-flex items-center gap-1.5 border border-gray-300 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {t.wl_check}
            </button>
          </div>

          {adding && (
            <form onSubmit={add} className="border border-gray-200 rounded-xl p-3 flex flex-col gap-3 bg-gray-50">
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1">{t.wl_services}</p>
                <select value="" onChange={e => e.target.value && setSvcIds(ids => (ids.includes(e.target.value) ? ids : [...ids, e.target.value]))} className={INPUT}>
                  <option value="">{t.wl_addService}</option>
                  {mains.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {svcIds.map(id => (
                    <button key={id} type="button" onClick={() => setSvcIds(ids => ids.filter(x => x !== id))} className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-full px-2.5 py-1 text-xs">{svcName(id)} <X size={12} /></button>
                  ))}
                </div>
              </div>
              {svcIds.length > 0 && (
                <select value={techId} onChange={e => setTechId(e.target.value)} className={INPUT}>
                  <option value="">{t.wl_anyTech}</option>
                  {techOptions.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              )}
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-gray-600">{t.wl_from}<input type="date" required min={today} max={lastDate} value={from} onChange={e => setFrom(e.target.value)} className={`${INPUT} mt-1`} /></label>
                <label className="text-xs text-gray-600">{t.wl_to}<input type="date" required min={from} max={lastDate} value={to} onChange={e => setTo(e.target.value)} className={`${INPUT} mt-1`} /></label>
              </div>
              <div>
                <p className="text-xs text-gray-600 mb-1">{t.wl_days}</p>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map(([n, l]) => (
                    <button key={n} type="button" onClick={() => setDays(ds => (ds.includes(n) ? ds.filter(x => x !== n) : [...ds, n]))}
                      className={`px-2.5 py-1 rounded-full border text-xs ${days.includes(n) ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{l}</button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TIMES.map(([id]) => (
                  <button key={id} type="button" onClick={() => setTime(id)}
                    className={`px-2.5 py-1 rounded-full border text-xs ${time === id ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{t[`wl_t_${id}`]}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder={t.wl_first} value={c.firstName} onChange={e => setC(v => ({ ...v, firstName: nameCase(e.target.value) }))} className={INPUT} />
                <input required placeholder={t.wl_last} value={c.lastName} onChange={e => setC(v => ({ ...v, lastName: nameCase(e.target.value) }))} className={INPUT} />
              </div>
              <PhoneField required placeholder={t.wl_phone} value={c.phone} onChange={v => setC(x => ({ ...x, phone: v }))} className={`${INPUT} flex`} />
              <input required type="email" placeholder={t.wl_email} value={c.email} onChange={e => setC(v => ({ ...v, email: emailCase(e.target.value) }))} className={INPUT} />
              <p className="text-xs text-gray-500">{t.wl_emailNote}</p>
              <button type="submit" disabled={busy} className="self-start bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">{busy ? '…' : t.wl_save}</button>
            </form>
          )}

          {!data && !error && <p className="text-sm text-gray-400 text-center py-4">…</p>}
          {data && (
            <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl">
              {waiting.length === 0 && <p className="p-4 text-sm text-gray-400 text-center">{t.wl_none}</p>}
              {waiting.map(e => (
                <div key={e.id} className="p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-gray-900">{e.customer_name} <span className="text-xs text-gray-400 font-normal">· {e.source === 'staff' ? t.wl_byStaff : t.wl_online}{e.replace_appointment_id ? ` · ${t.wl_hasBooking}` : ''}</span></p>
                    <p className="text-xs text-gray-600">{e.lines.filter(l => !l.asAddon).map(l => svcName(l.serviceId)).join(', ')}</p>
                    <p className="text-xs text-gray-500">{describeWindow(e)}</p>
                    <p className="text-xs text-gray-400">{e.customer_phone} · {e.customer_email}</p>
                  </div>
                  <button type="button" onClick={() => remove(e.id)} title={t.wl_remove} className="p-1.5 text-gray-400 hover:text-red-600"><Trash2 size={16} /></button>
                </div>
              ))}
            </div>
          )}
          {booked.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{t.wl_recentBooked}</p>
              <ul className="text-sm text-gray-600 list-disc pl-5">{booked.map(e => <li key={e.id}>{e.customer_name} · {e.lines.filter(l => !l.asAddon).map(l => svcName(l.serviceId)).join(', ')}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
