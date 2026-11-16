import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { formatDuration, formatDateLabel } from '../../utils/schedule.mjs'
import { orderCategories, parseCategoryOrder } from '../../utils/serviceOrder.mjs'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'
import {
  CalendarClock, Check, Clock, Users, Mail, CalendarX, Plus, Trash2,
  ToggleLeft, ToggleRight, ChevronLeft, X, AlertTriangle, Link2, Copy, ExternalLink, ChevronUp, ChevronDown, FileText,
} from 'lucide-react'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

const INTERVALS   = [5, 10, 15, 20, 30, 60]
const CLEANUPS    = [0, 5, 10, 15, 20, 30]
const NOTICE      = [0, 30, 60, 120, 180, 360, 720, 1440, 2880] // minutes
const ADVANCE     = [7, 14, 30, 60, 90, 180, 365] // days

function noticeLabel(t, m) {
  if (m === 0) return t.as_noMin
  if (m < 60) return fill(t.ad_minutes, { n: m })
  if (m < 1440) return m === 60 ? t.as_hour : fill(t.as_hours, { n: m / 60 })
  return m === 1440 ? t.as_day : fill(t.as_days, { n: m / 1440 })
}

function advanceLabel(t, d) {
  if (d === 365) return t.as_yearAhead
  if (d < 30) return d === 7 ? t.as_weekAhead : fill(t.as_weeksAhead, { n: d / 7 })
  return d === 30 ? t.as_monthAhead : fill(t.as_monthsAhead, { n: Math.round(d / 30) })
}
const DURATIONS   = Array.from({ length: 60 }, (_, i) => (i + 1) * 5) // 5min … 5h

const DEFAULTS = {
  booking_enabled: false,
  booking_slot_interval_min: 15,
  booking_cleanup_min: 5,
  lunch_duration_min: 30,
  booking_min_notice_min: 120,
  booking_max_advance_days: 60,
  booking_cancel_cutoff_hours: 24,
  booking_approval_threshold: 0,
  booking_max_group_size: 4,
  booking_email_confirmations: false,
}

const BOOL_KEYS = ['booking_enabled', 'booking_email_confirmations']

function asBool(v) { return v === true || v === 'true' }

function Section({ icon: Icon, title, desc, children }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Icon size={16} /> {title}</h2>
      {desc && <p className="text-xs text-gray-500 mt-1">{desc}</p>}
      <div className="mt-4">{children}</div>
    </div>
  )
}

function Row({ label, hint, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-3 border-b border-gray-100 last:border-0 first:pt-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-700">{label}</p>
        {hint && <p className="text-xs text-gray-400 mt-0.5">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Toggle({ on, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${on ? 'text-green-600' : 'text-gray-400'} disabled:opacity-40`}
    >
      {on ? <ToggleRight size={26} /> : <ToggleLeft size={26} />}
    </button>
  )
}

export default function AppointmentSettings() {
  const { t } = useLanguage()
  const [loading,  setLoading]  = useState(true)
  const [rules,    setRules]    = useState(DEFAULTS)
  const [saved,    setSaved]    = useState(false)
  const [error,    setError]    = useState('')

  const [services,     setServices]     = useState([])
  const [categoryOrder, setCategoryOrder] = useState([])
  const [orderError,   setOrderError]   = useState('')
  const [editingDesc,  setEditingDesc]  = useState(null)
  const [techs,        setTechs]        = useState([])
  const [techServices, setTechServices] = useState([])
  const [editingTechsFor, setEditingTechsFor] = useState(null)

  const [closures, setClosures] = useState([])
  const [newClosure, setNewClosure] = useState({ startDate: '', endDate: '', reason: '' })
  const [closureError, setClosureError] = useState('')

  useEffect(() => {
    Promise.all([
      db.getSettings(), db.getServices(), db.getTechs(), db.getTechServices(),
      db.getTimeOff(null, torontoToday()),
    ]).then(([settings, svcs, ts, tsv, closed]) => {
      const r = { ...DEFAULTS }
      for (const k of Object.keys(DEFAULTS)) {
        if (settings[k] !== undefined && settings[k] !== null) {
          r[k] = BOOL_KEYS.includes(k) ? asBool(settings[k]) : Number(settings[k])
        }
      }
      setRules(r)
      setServices(svcs)
      setCategoryOrder(parseCategoryOrder(settings.booking_category_order))
      setTechs(ts.filter(t => t.is_active))
      setTechServices(tsv)
      setClosures(closed)
      setLoading(false)
    }).catch(err => { setError(err.message); setLoading(false) })
  }, [])

  function setRule(key, value) { setRules(r => ({ ...r, [key]: value })); setSaved(false) }

  async function saveRules(e) {
    e?.preventDefault()
    setError('')
    try {
      await db.updateSettings(rules)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setError(err.message || t.ad_saveFailed)
    }
  }

  // ── Services ───────────────────────────────────────────────────────────────
  const activeServices = services.filter(s => s.is_active)
  const categories = orderCategories(activeServices.map(s => s.category), categoryOrder)
  const servicesIn = cat => activeServices
    .filter(s => s.category === cat)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))

  async function moveCategory(cat, dir) {
    const list = [...categories]
    const i = list.indexOf(cat)
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    setCategoryOrder(list)
    setOrderError('')
    try {
      await db.updateSettings({ booking_category_order: JSON.stringify(list) })
    } catch (err) {
      setOrderError(err.message)
    }
  }

  async function moveService(cat, id, dir) {
    const list = servicesIn(cat)
    const i = list.findIndex(s => s.id === id)
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    const changed = list.map((s, idx) => ({ id: s.id, sort_order: idx, was: s.sort_order ?? 0 })).filter(x => x.sort_order !== x.was)
    setServices(all => all.map(s => {
      const c = changed.find(x => x.id === s.id)
      return c ? { ...s, sort_order: c.sort_order } : s
    }))
    setOrderError('')
    const results = await Promise.all(changed.map(c => db.updateServiceStrict(c.id, { sort_order: c.sort_order })))
    const failed = results.find(Boolean)
    if (failed) setOrderError(/sort_order/.test(failed) ? 'Run migration 022_service_order.sql in Supabase to save service order.' : failed)
  }
  const activeTechIds = useMemo(() => new Set(techs.map(t => t.id)), [techs])

  function techsFor(serviceId) {
    return techServices.filter(r => r.service_id === serviceId && activeTechIds.has(r.tech_id)).map(r => r.tech_id)
  }

  async function updateService(id, patch) {
    setServices(list => list.map(s => (s.id === id ? { ...s, ...patch } : s)))
    await db.updateService(id, patch)
  }

  async function saveServiceTechs(serviceId, techIds) {
    // Keep rows for inactive techs untouched
    const inactiveKept = techServices
      .filter(r => r.service_id === serviceId && !activeTechIds.has(r.tech_id))
      .map(r => r.tech_id)
    const all = [...new Set([...techIds, ...inactiveKept])]
    await db.setServiceTechs(serviceId, all)
    setTechServices(rows => [
      ...rows.filter(r => r.service_id !== serviceId),
      ...all.map(tech_id => ({ tech_id, service_id: serviceId })),
    ])
    setEditingTechsFor(null)
  }

  // ── Business closed dates ──────────────────────────────────────────────────
  async function addClosure(e) {
    e.preventDefault()
    setClosureError('')
    const { startDate, reason } = newClosure
    const endDate = newClosure.endDate || startDate
    if (!startDate) { setClosureError(t.ad_pickStart); return }
    if (endDate < startDate) { setClosureError(t.ad_endBefore); return }
    try {
      const row = await db.addTimeOff({ techId: null, startDate, endDate, reason })
      setClosures(c => [...c, row].sort((a, b) => a.start_date.localeCompare(b.start_date)))
      setNewClosure({ startDate: '', endDate: '', reason: '' })
    } catch (err) {
      setClosureError(err.message)
    }
  }

  async function removeClosure(id) {
    await db.deleteTimeOff(id)
    setClosures(c => c.filter(r => r.id !== id))
  }

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>

  const editingService = services.find(s => s.id === editingTechsFor)

  return (
    <div className="max-w-3xl mx-auto">
      <Link to="/admin/settings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
        <ChevronLeft size={16} /> {t.ad_admin}
      </Link>
      <SetupReviewBanner area="booking" />
      <h1 className="text-2xl font-bold text-gray-900">{t.ad_linkAppt}</h1>
      <p className="text-sm text-gray-500 mt-0.5 mb-6">
        {t.as_intro}{' '}
        {t.as_introA} <Link to="/admin/shifts" className="text-pink-600 hover:underline">{t.ad_linkShifts}</Link> {t.as_introB}
      </p>

      <div className="flex flex-col gap-5">
        {/* ── Public links ── */}
        <Section
          icon={Link2}
          title={t.as_linkTitle}
          desc={t.as_linkDesc}
        >
          <div className="flex flex-col gap-3">
            <PublicLink label={t.as_linkBook} path="/book" />
            <PublicLink label={t.as_linkManage} path="/book/manage" />
          </div>
          {!rules.booking_enabled && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-3">
              {t.as_offNote}
            </p>
          )}
        </Section>

        {/* ── Online booking + rules ── */}
        <form onSubmit={saveRules} className="flex flex-col gap-5">
          <Section icon={CalendarClock} title={t.as_online}>
            <Row
              label={t.as_accept}
              hint={t.as_acceptH}
            >
              <Toggle on={rules.booking_enabled} onClick={() => setRule('booking_enabled', !rules.booking_enabled)} />
            </Row>
            <Row label={t.as_interval} hint={t.as_intervalH}>
              <select value={rules.booking_slot_interval_min} onChange={e => setRule('booking_slot_interval_min', +e.target.value)} className={INPUT}>
                {INTERVALS.map(m => <option key={m} value={m}>{fill(t.as_every, { n: m })}</option>)}
              </select>
            </Row>
            <Row label={t.as_lunch} hint={t.as_lunchH}>
              <select value={rules.lunch_duration_min} onChange={e => setRule('lunch_duration_min', +e.target.value)} className={INPUT}>
                {[15, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{fill(t.ad_minutes, { n: m })}</option>)}
              </select>
            </Row>
            <Row label={t.as_cleanup} hint={t.as_cleanupH}>
              <select value={rules.booking_cleanup_min} onChange={e => setRule('booking_cleanup_min', +e.target.value)} className={INPUT}>
                {CLEANUPS.map(m => <option key={m} value={m}>{m === 0 ? t.ad_none : fill(t.ad_minutes, { n: m })}</option>)}
              </select>
            </Row>
            <Row label={t.as_notice} hint={t.as_noticeH}>
              <select value={rules.booking_min_notice_min} onChange={e => setRule('booking_min_notice_min', +e.target.value)} className={INPUT}>
                {NOTICE.map(v => <option key={v} value={v}>{noticeLabel(t, v)}</option>)}
              </select>
            </Row>
            <Row label={t.as_advance} hint={t.as_advanceH}>
              <select value={rules.booking_max_advance_days} onChange={e => setRule('booking_max_advance_days', +e.target.value)} className={INPUT}>
                {ADVANCE.map(v => <option key={v} value={v}>{advanceLabel(t, v)}</option>)}
              </select>
            </Row>
            <Row label={t.as_cutoff} hint={t.as_cutoffH}>
              <div className="flex items-center gap-2">
                <input
                  type="number" min="0" max="168" step="1"
                  value={rules.booking_cancel_cutoff_hours}
                  onChange={e => setRule('booking_cancel_cutoff_hours', Math.max(0, parseInt(e.target.value) || 0))}
                  className={`${INPUT} w-24`}
                />
                <span className="text-sm text-gray-500">{t.as_hoursUnit}</span>
              </div>
            </Row>
          </Section>

          <Section
            icon={Users}
            title={t.as_groups}
          >
            <Row label={t.as_maxGroup} hint={t.as_maxGroupH}>
              <select value={rules.booking_max_group_size} onChange={e => setRule('booking_max_group_size', +e.target.value)} className={INPUT}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                  <option key={n} value={n}>{n === 1 ? t.as_noGroups : fill(t.as_people, { n })}</option>
                ))}
              </select>
            </Row>
            <Row
              label={t.as_approval}
              hint={t.as_approvalH}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500">$</span>
                <input
                  type="number" min="0" step="1"
                  value={rules.booking_approval_threshold}
                  onChange={e => setRule('booking_approval_threshold', Math.max(0, parseFloat(e.target.value) || 0))}
                  className={`${INPUT} w-28`}
                />
              </div>
            </Row>
            {rules.booking_approval_threshold > 0 && (
              <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-2">
                {fill(t.as_approvalA, { x: fmt(rules.booking_approval_threshold) })} <strong>{t.as_pending}</strong> {t.as_approvalB}
              </p>
            )}
          </Section>

          <Section icon={Mail} title={t.as_emails}>
            <Row label={t.as_sendEmails} hint={t.as_sendEmailsH}>
              <Toggle on={false} disabled onClick={() => {}} />
            </Row>
          </Section>

          <div>
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700"
            >
              {saved ? <><Check size={16} /> {t.ad_saved}</> : t.as_saveRules}
            </button>
            {error && <p className="text-sm text-red-600 text-center mt-2">{error}</p>}
          </div>
        </form>

        {/* ── Services ── */}
        <Section
          icon={Clock}
          title={t.as_svcTitle}
          desc={t.as_svcDesc}
        >
          {orderError && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{orderError}</p>}
          {categories.length === 0 && <p className="text-sm text-gray-400">{t.ad_noServices}</p>}
          <div className="flex flex-col gap-4">
            {categories.map((cat, ci) => (
              <div key={cat} className="border border-gray-100 rounded-lg overflow-hidden">
                <div className="flex items-center gap-2 px-2 py-1.5 bg-gray-50">
                  <OrderArrows
                    label={cat}
                    onUp={ci > 0 ? () => moveCategory(cat, -1) : null}
                    onDown={ci < categories.length - 1 ? () => moveCategory(cat, 1) : null}
                  />
                  <span className="text-xs font-semibold text-gray-700 flex-1">{cat}</span>
                  <span className="text-[11px] text-gray-400">{ci === 0 ? t.as_firstTab : fill(t.as_tab, { n: ci + 1 })}</span>
                </div>
                {servicesIn(cat).map((svc, si, arr) => {
                  const count = techsFor(svc.id).length
                  return (
                    <div key={svc.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-2 border-t border-gray-100">
                      <OrderArrows
                        label={svc.name}
                        onUp={si > 0 ? () => moveService(cat, svc.id, -1) : null}
                        onDown={si < arr.length - 1 ? () => moveService(cat, svc.id, 1) : null}
                      />
                      <div className="flex-1 min-w-[140px]">
                        <p className="text-sm font-medium text-gray-900">{svc.name}</p>
                        <p className="text-xs text-gray-500">{svc.price > 0 ? fmt(svc.price) : t.as_customPrice}</p>
                      </div>
                      <select
                        value={svc.duration_min ?? 30}
                        onChange={e => updateService(svc.id, { duration_min: +e.target.value })}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                        title={t.as_duration}
                      >
                        {DURATIONS.map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
                      </select>
                      <button
                        type="button"
                        onClick={() => setEditingTechsFor(svc.id)}
                        className={`text-xs font-medium px-2 py-1 rounded-lg border ${
                          count === 0 ? 'border-red-200 bg-red-50 text-red-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {count === 0 ? <span className="flex items-center gap-1"><AlertTriangle size={12} /> {t.as_noTechs}</span>
                          : fill(t.as_techCount, { n: count })}
                      </button>
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={svc.bookable_online ?? true}
                          onChange={e => updateService(svc.id, { bookable_online: e.target.checked })}
                          className="rounded"
                        />
                        {t.as_onlineChk}
                      </label>
                      <button
                        type="button"
                        onClick={() => setEditingDesc(d => (d === svc.id ? null : svc.id))}
                        className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg border ${
                          svc.description ? 'border-pink-200 bg-pink-50 text-pink-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                        }`}
                        title={svc.description || t.as_addDescT}
                      >
                        <FileText size={12} /> {svc.description ? t.as_desc : t.as_addDesc}
                      </button>
                      {editingDesc === svc.id && (
                        <DescriptionEditor
                          initial={svc.description ?? ''}
                          onSave={async text => {
                            const value = text.trim() || null
                            const err = await db.updateServiceStrict(svc.id, { description: value })
                            if (err) return /description/.test(err) ? 'Run migration 023_service_description.sql in Supabase first.' : err
                            setServices(list => list.map(s => (s.id === svc.id ? { ...s, description: value } : s)))
                            return null
                          }}
                          onClose={() => setEditingDesc(null)}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </Section>

        {/* ── Closed dates ── */}
        <Section
          icon={CalendarX}
          title={t.as_closedTitle}
          desc={t.as_closedDesc}
        >
          {closures.length > 0 && (
            <div className="flex flex-col gap-2 mb-4">
              {closures.map(c => (
                <div key={c.id} className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg text-sm">
                  <div>
                    <span className="font-medium text-gray-800">
                      {formatDateLabel(c.start_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      {c.end_date !== c.start_date && <> – {formatDateLabel(c.end_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</>}
                    </span>
                    {c.reason && <span className="text-gray-500"> · {c.reason}</span>}
                  </div>
                  <button type="button" onClick={() => removeClosure(c.id)} className="text-gray-400 hover:text-red-500">
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={addClosure} className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t.ad_from}</label>
              <input type="date" value={newClosure.startDate} min={torontoToday()}
                onChange={e => setNewClosure(n => ({ ...n, startDate: e.target.value }))} className={INPUT} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">{t.ad_toOpt}</label>
              <input type="date" value={newClosure.endDate} min={newClosure.startDate || torontoToday()}
                onChange={e => setNewClosure(n => ({ ...n, endDate: e.target.value }))} className={INPUT} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs text-gray-500 mb-1">{t.ad_reason}</label>
              <input value={newClosure.reason} placeholder={t.as_closedPh}
                onChange={e => setNewClosure(n => ({ ...n, reason: e.target.value }))} className={`${INPUT} w-full`} />
            </div>
            <button type="submit" className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
              <Plus size={15} /> {t.ad_add}
            </button>
          </form>
          {closureError && <p className="text-xs text-red-600 mt-2">{closureError}</p>}
        </Section>
      </div>

      {editingService && (
        <ServiceTechsModal
          service={editingService}
          techs={techs}
          selected={techsFor(editingService.id)}
          onClose={() => setEditingTechsFor(null)}
          onSave={ids => saveServiceTechs(editingService.id, ids)}
        />
      )}
    </div>
  )
}

const DESC_MAX = 300

/** Inline editor for a service's booking-page description. onSave returns an error message or null. */
function DescriptionEditor({ initial, onSave, onClose }) {
  const { t } = useLanguage()
  const [text, setText] = useState(initial)
  const [state, setState] = useState({ saving: false, error: '' })

  async function save() {
    setState({ saving: true, error: '' })
    const error = await onSave(text)
    if (error) setState({ saving: false, error })
    else onClose()
  }

  return (
    <div className="w-full pl-7 pr-1 pb-1">
      <textarea
        autoFocus
        rows={3}
        maxLength={DESC_MAX}
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder={t.as_descPh}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
      />
      <div className="flex items-center gap-2 mt-1">
        <span className="text-[11px] text-gray-400 flex-1">{fill(t.as_descNote, { n: text.length, max: DESC_MAX })}</span>
        <button type="button" onClick={onClose} className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1">{t.ad_cancel}</button>
        <button type="button" onClick={save} disabled={state.saving}
          className="text-xs font-medium bg-pink-600 text-white rounded-lg px-3 py-1 hover:bg-pink-700 disabled:opacity-50">
          {state.saving ? t.ad_saving : t.ad_save}
        </button>
      </div>
      {state.error && <p className="text-xs text-red-600 mt-1">{state.error}</p>}
    </div>
  )
}

function OrderArrows({ label, onUp, onDown }) {
  const { t } = useLanguage()
  const cls = 'p-0.5 rounded text-gray-400 hover:text-pink-600 hover:bg-white disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400'
  return (
    <span className="flex flex-col shrink-0">
      <button type="button" disabled={!onUp} onClick={onUp ?? undefined} className={cls} aria-label={fill(t.as_moveUp, { x: label })}><ChevronUp size={15} /></button>
      <button type="button" disabled={!onDown} onClick={onDown ?? undefined} className={cls} aria-label={fill(t.as_moveDown, { x: label })}><ChevronDown size={15} /></button>
    </span>
  )
}

function PublicLink({ label, path }) {
  const { t } = useLanguage()
  const url = `${window.location.origin}${path}`
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // Older browsers / non-HTTPS: fall back to a hidden textarea
      const ta = document.createElement('textarea')
      ta.value = url
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div>
      <p className="text-xs font-medium text-gray-600 mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-0 truncate border border-gray-200 bg-gray-50 rounded-lg px-3 py-2 text-sm text-pink-700 hover:underline"
          title={url}
        >
          {url}
        </a>
        <button
          type="button"
          onClick={copy}
          className={`flex items-center gap-1 shrink-0 rounded-lg px-3 py-2 text-sm font-medium border ${
            copied ? 'border-green-300 bg-green-50 text-green-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'
          }`}
        >
          {copied ? <><Check size={14} /> {t.as_copied}</> : <><Copy size={14} /> {t.as_copy}</>}
        </button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 shrink-0 rounded-lg px-3 py-2 text-sm font-medium border border-gray-300 text-gray-700 hover:bg-gray-50"
          title={t.as_openT}
        >
          <ExternalLink size={14} /> <span className="hidden sm:inline">{t.as_open}</span>
        </a>
      </div>
    </div>
  )
}

function ServiceTechsModal({ service, techs, selected, onClose, onSave }) {
  const { t } = useLanguage()
  const [ids, setIds] = useState(new Set(selected))
  const [saving, setSaving] = useState(false)

  function toggle(id) {
    setIds(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function save() {
    setSaving(true)
    await onSave([...ids])
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-1">
          <h3 className="font-semibold text-gray-900">{fill(t.as_whoCan, { x: service.name })}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4">{t.as_whoCanH}</p>
        <div className="flex justify-end gap-3 text-xs mb-2">
          <button className="text-pink-600 hover:underline" onClick={() => setIds(new Set(techs.map(x => x.id)))}>{t.ad_selectAll}</button>
          <button className="text-gray-500 hover:underline" onClick={() => setIds(new Set())}>{t.ad_clear}</button>
        </div>
        <div className="flex flex-col gap-1 max-h-72 overflow-y-auto mb-4">
          {techs.map(x => (
            <label key={x.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
              <input type="checkbox" checked={ids.has(x.id)} onChange={() => toggle(x.id)} className="rounded" />
              {x.name}
            </label>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.ad_cancel}</button>
          <button onClick={save} disabled={saving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? t.ad_saving : t.ad_save}
          </button>
        </div>
      </div>
    </div>
  )
}
