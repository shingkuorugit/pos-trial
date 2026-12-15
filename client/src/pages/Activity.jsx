import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ShieldAlert, Loader2, ArrowRight } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { addDays, salonToUtc, utcToSalon, formatMinutes, formatDateLabel } from '../utils/schedule.mjs'
import { ROLES } from '../utils/roles.js'
import StaffMoneyReview from '../components/StaffMoneyReview.jsx'
import { useSecuritySettings } from '../hooks/useSecurity.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const money = v => (v == null || v === '' ? '—' : Number(v) > 0 ? fmt(Number(v)) : 'TBD')

/** Owner-only: every change staff (and online clients) made to appointments and slips. */
export default function Activity() {
  const { t } = useLanguage()
  const today = torontoToday()
  const [params] = useSearchParams()
  const [from, setFrom] = useState(() => (DATE_RE.test(params.get('from') ?? '') ? params.get('from') : addDays(today, -6)))
  const [to, setTo] = useState(() => (DATE_RE.test(params.get('to') ?? '') ? params.get('to') : today))
  const [flaggedOnly, setFlaggedOnly] = useState(() => params.get('flagged') === '1')
  const [staff, setStaff] = useState('')
  const [loyaltyOnly, setLoyaltyOnly] = useState(() => params.get('type') === 'loyalty')
  const [data, setData] = useState(null) // { rows, missing, key }
  const [error, setError] = useState('')
  const secSettings = useSecuritySettings()
  const reviewOn = String(secSettings?.staff_review_enabled ?? '').toLowerCase() === 'true'

  const key = `${from}|${to}`
  useEffect(() => {
    let cancelled = false
    db.getActivity(salonToUtc(from, 0).toISOString(), salonToUtc(addDays(to, 1), 0).toISOString())
      .then(res => { if (!cancelled) { setData({ ...res, key }); setError('') } })
      .catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [from, to, key])

  const loading = !data || data.key !== key
  const all = useMemo(() => (loading ? [] : data.rows), [data, loading])
  const staffNames = useMemo(() => [...new Set(all.map(r => r.actor_name || '—'))].sort(), [all])
  const rows = all.filter(r => (!flaggedOnly || r.flagged) && (!staff || (r.actor_name || '—') === staff) && (!loyaltyOnly || String(r.action).startsWith('credits')))

  const byStaff = useMemo(() => {
    const m = new Map()
    for (const r of all) {
      const k = r.actor_name || '—'
      if (!m.has(k)) m.set(k, { name: k, changes: 0, cancels: 0, noShows: 0, deleted: 0, voids: 0, flagged: 0 })
      const s = m.get(k)
      s.changes++
      if (r.action === 'status' && r.to_value === 'cancelled') s.cancels++
      if (r.action === 'status' && r.to_value === 'no_show') s.noShows++
      if (r.action === 'deleted') s.deleted++
      if (r.action === 'voided') s.voids++
      if (r.flagged) s.flagged++
    }
    return [...m.values()].sort((a, b) => b.flagged - a.flagged || b.changes - a.changes)
  }, [all])

  const groups = useMemo(() => {
    const out = []
    for (const r of rows) {
      const d = utcToSalon(r.at).date
      if (!out.length || out[out.length - 1].date !== d) out.push({ date: d, rows: [] })
      out[out.length - 1].rows.push(r)
    }
    return out
  }, [rows])

  const flaggedCount = all.filter(r => r.flagged).length
  const statusName = s => t[`cal_status_${s}`] ?? s
  const roleName = v => t['role_' + v] ?? ROLES.find(x => x.value === v)?.label ?? v ?? '—'

  function describe(r) {
    switch (r.action) {
      case 'created': return { what: t.act_created, change: r.detail === 'online' ? t.cal_online : r.detail === 'walk_in' ? t.cal_walkIn : null }
      case 'status': return { what: t.act_status, change: `${statusName(r.from_value)} → ${statusName(r.to_value)}`, note: r.detail }
      case 'price': return { what: t.act_price, change: `${money(r.from_value)} → ${money(r.to_value)}` }
      case 'edited': return { what: t.act_edited, note: r.detail }
      case 'rescheduled': return { what: t.act_rescheduled, change: r.from_value ? `${r.from_value} → ${r.to_value}` : r.to_value }
      case 'split': return { what: t.act_split, note: r.detail }
      case 'tech_moved': return { what: t.act_techMoved, change: `${r.from_value || '—'} → ${r.to_value || '—'}` }
      case 'deleted': return { what: r.entity === 'slip' ? t.act_deleted_slip : t.act_deleted_appointment, note: r.detail }
      case 'voided': return { what: t.act_voided, note: r.detail }
      case 'payment': return { what: t.act_payment, change: `${money(r.from_value)} → ${money(r.to_value)}` }
      case 'total': return { what: t.act_total, change: `${money(r.from_value)} → ${money(r.to_value)}` }
      case 'role': return { what: t.act_role, change: `${roleName(r.from_value)} → ${roleName(r.to_value)}` }
      case 'tech_link': return { what: t.act_techLink }
      case 'login_created': return { what: t.act_loginCreated, change: roleName(r.to_value), note: r.detail }
      case 'login_deactivated': return { what: t.act_loginDeactivated }
      case 'login_reactivated': return { what: t.act_loginReactivated }
      case 'login_removed': return { what: t.act_loginRemoved }
      case 'exported': return { what: t.act_exported, note: r.detail }
      case 'login': return { what: t.act_login, note: r.detail }
      case 'credits_referral': return { what: t.act_creditsReferral, change: `${r.from_value} → ${r.to_value}`, note: r.detail }
      case 'credits_adjusted': return { what: t.act_creditsAdjusted, change: `${r.from_value} → ${r.to_value}`, note: r.detail }
      case 'email_changed': return { what: t.act_emailChanged, change: `${r.from_value || '—'} → ${r.to_value || '—'}` }
      case 'shift_changed': return { what: t.act_shift, change: `${r.detail}: ${r.from_value} → ${r.to_value}` }
      case 'shift_reset': return { what: t.act_shiftReset, change: `${r.detail}: ${r.from_value} → ${r.to_value}` }
      default: return { what: r.action }
    }
  }

  function refLabel(r) {
    if (!r.ref_time || r.entity === 'shift' || r.entity === 'user' || r.entity === 'export' || r.entity === 'login' || r.entity === 'client') return null
    const s = utcToSalon(r.ref_time)
    return r.entity === 'slip'
      ? t.act_slipOf.replace('{d}', formatDateLabel(s.date, { month: 'short', day: 'numeric' }))
      : t.act_apptAt.replace('{t}', `${formatDateLabel(s.date, { month: 'short', day: 'numeric' })} ${formatMinutes(s.minutes)}`)
  }

  function openLink(r) {
    if (r.entity === 'shift') return '/staff-hours'
    if (r.entity === 'user') return '/admin/logins'
    if (r.entity === 'export' || r.entity === 'login' || r.entity === 'client') return null
    if (r.entity === 'slip') return r.action === 'deleted' ? null : `/slips/${r.entity_id}`
    if (r.action === 'deleted') return null
    const d = r.ref_time ? utcToSalon(r.ref_time).date : utcToSalon(r.at).date
    return `/calendar?date=${d}&appt=${r.entity_id}`
  }

  const preset = (days) => { setTo(today); setFrom(addDays(today, -(days - 1))) }
  const presetActive = days => to === today && from === addDays(today, -(days - 1))

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">{t.act_title}</h1>
        <Link to="/admin/logins" className="text-sm font-semibold text-pink-600 hover:underline shrink-0 mt-1">{t.act_options}</Link>
      </div>
      <p className="text-sm text-gray-500 mt-1 mb-5">{t.act_sub}</p>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {[[1, t.act_today], [7, t.act_7], [30, t.act_30]].map(([n, label]) => (
          <button key={n} onClick={() => preset(n)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium border ${presetActive(n) ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-300'}`}>
            {label}
          </button>
        ))}
        <input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)}
          className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white" />
        <span className="text-gray-400">–</span>
        <input type="date" value={to} min={from} max={today} onChange={e => e.target.value && setTo(e.target.value)}
          className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white" />
        <select value={staff} onChange={e => setStaff(e.target.value)} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white">
          <option value="">{t.act_allStaff}</option>
          {staffNames.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={loyaltyOnly} onChange={e => setLoyaltyOnly(e.target.checked)} className="rounded" />
          {t.act_loyaltyOnly}
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-700 ml-auto cursor-pointer">
          <input type="checkbox" checked={flaggedOnly} onChange={e => setFlaggedOnly(e.target.checked)} className="rounded" />
          {t.act_flaggedOnly}
        </label>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}
      {loading && !error && <div className="flex justify-center py-16 text-gray-400"><Loader2 className="animate-spin" /></div>}
      {!loading && data.missing && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">{t.act_needMigration}</div>
      )}

      {!loading && !data.missing && (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
            <Tile label={t.act_colChanges} value={all.length} />
            <Tile label={t.act_flaggedCount} value={flaggedCount} alert={flaggedCount > 0} onClick={() => setFlaggedOnly(true)} />
            <Tile label={t.act_colCancels} value={byStaff.reduce((s, x) => s + x.cancels, 0)} />
            <Tile label={`${t.act_colDeleted} / ${t.act_colVoids}`} value={byStaff.reduce((s, x) => s + x.deleted + x.voids, 0)} />
          </div>

          {reviewOn && <StaffMoneyReview from={from} to={to} />}

          {byStaff.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 mb-5 overflow-x-auto">
              <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.act_byStaff}</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-gray-500 border-y border-gray-100">
                    <th className="text-left font-medium px-4 py-2">{t.act_colStaff}</th>
                    {[t.act_colChanges, t.act_colCancels, t.act_colNoShows, t.act_colDeleted, t.act_colVoids, t.act_colFlagged].map(h => (
                      <th key={h} className="text-right font-medium px-3 py-2 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {byStaff.map(s => (
                    <tr key={s.name} className="border-b border-gray-50 last:border-0 hover:bg-gray-50 cursor-pointer" onClick={() => setStaff(s.name === staff ? '' : s.name)}>
                      <td className={`px-4 py-2 font-medium ${s.name === staff ? 'text-pink-700' : 'text-gray-900'}`}>{s.name}</td>
                      {[s.changes, s.cancels, s.noShows, s.deleted, s.voids].map((v, i) => (
                        <td key={i} className="text-right px-3 py-2 tabular-nums text-gray-700">{v || '·'}</td>
                      ))}
                      <td className={`text-right px-3 py-2 tabular-nums font-semibold ${s.flagged ? 'text-red-600' : 'text-gray-400'}`}>{s.flagged || '·'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {groups.length === 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-400">{t.act_none}</div>
          )}
          {groups.map(g => (
            <div key={g.date} className="mb-5">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                {formatDateLabel(g.date, { weekday: 'long', month: 'long', day: 'numeric' })}
              </p>
              <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
                {g.rows.map(r => {
                  const d = describe(r)
                  const link = openLink(r)
                  const ref = refLabel(r)
                  return (
                    <div key={r.id} className={`px-4 py-3 flex gap-3 ${r.flagged ? 'bg-red-50/60' : ''}`}>
                      <span className="w-16 shrink-0 text-xs text-gray-500 pt-0.5 tabular-nums">{formatMinutes(utcToSalon(r.at).minutes)}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-800">
                          <span className="font-semibold text-gray-900">{r.actor_name || '—'}</span>{' '}
                          <span className={r.action === 'deleted' ? 'font-semibold text-red-700' : ''}>{d.what}</span>
                          {r.customer_name && <> · <span className="font-medium">{r.customer_name}</span></>}
                        </p>
                        {d.change && <p className="text-xs text-gray-600 mt-0.5 break-words">{d.change}</p>}
                        {d.note && <p className="text-xs text-gray-500 mt-0.5 italic break-words">“{d.note}”</p>}
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {ref}{ref && r.amount != null && ' · '}{r.amount != null && money(r.amount)}
                        </p>
                        {r.flagged && (
                          <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-700 bg-red-100 rounded-full px-2 py-0.5">
                            <ShieldAlert size={12} /> {r.flag_reason}
                          </p>
                        )}
                      </div>
                      {link && (
                        <Link to={link} className="self-center flex items-center gap-1 text-xs font-medium text-pink-600 hover:underline shrink-0">
                          {t.act_open} <ArrowRight size={12} />
                        </Link>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function Tile({ label, value, alert, onClick }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`text-left rounded-xl border p-4 ${alert ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200'} ${onClick ? 'hover:border-pink-300' : 'cursor-default'}`}>
      <p className={`text-xs mb-1 ${alert ? 'text-red-700' : 'text-gray-500'}`}>{label}</p>
      <p className={`text-2xl font-bold ${alert ? 'text-red-700' : 'text-gray-900'}`}>{value}</p>
    </button>
  )
}
