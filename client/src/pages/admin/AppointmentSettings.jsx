import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { formatDuration, formatDateLabel } from '../../utils/schedule.mjs'
import { orderCategories, parseCategoryOrder } from '../../utils/serviceOrder.mjs'
import {
  CalendarClock, Check, Clock, Users, Mail, CalendarX, Plus, Trash2,
  ToggleLeft, ToggleRight, ChevronLeft, X, AlertTriangle, Link2, Copy, ExternalLink, ChevronUp, ChevronDown, FileText,
} from 'lucide-react'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

const INTERVALS   = [5, 10, 15, 20, 30, 60]
const CLEANUPS    = [0, 5, 10, 15, 20, 30]
const NOTICE      = [[0, 'No minimum'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [180, '3 hours'],
                     [360, '6 hours'], [720, '12 hours'], [1440, '1 day'], [2880, '2 days']]
const ADVANCE     = [[7, '1 week'], [14, '2 weeks'], [30, '1 month'], [60, '2 months'], [90, '3 months'],
                     [180, '6 months'], [365, '1 year']]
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
      setError(err.message || 'Failed to save')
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
    if (!startDate) { setClosureError('Pick a start date'); return }
    if (endDate < startDate) { setClosureError('End date is before start date'); return }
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

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>

  const editingService = services.find(s => s.id === editingTechsFor)

  return (
    <div className="max-w-3xl mx-auto">
      <Link to="/admin/settings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
        <ChevronLeft size={16} /> Admin
      </Link>
      <h1 className="text-2xl font-bold text-gray-900">Appointment Settings</h1>
      <p className="text-sm text-gray-500 mt-0.5 mb-6">
        Rules for online booking, how long each service takes, and days the salon is closed.
        Tech shifts are set on the <Link to="/admin/shifts" className="text-pink-600 hover:underline">Shifts</Link> page.
      </p>

      <div className="flex flex-col gap-5">
        {/* ── Public links ── */}
        <Section
          icon={Link2}
          title="Booking link"
          desc="Put this link on your website, Instagram or Google profile. Customers book here without a login."
        >
          <div className="flex flex-col gap-3">
            <PublicLink label="Book an appointment" path="/book" />
            <PublicLink label="Manage a booking (cancel / reschedule)" path="/book/manage" />
          </div>
          {!rules.booking_enabled && (
            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-3">
              Online booking is switched off below. The page will tell customers to call the salon until you turn it on and save.
            </p>
          )}
        </Section>

        {/* ── Online booking + rules ── */}
        <form onSubmit={saveRules} className="flex flex-col gap-5">
          <Section icon={CalendarClock} title="Online booking">
            <Row
              label="Accept online bookings"
              hint="When off, the public booking page shows a 'not available' message. Leave off until you're ready to share the link."
            >
              <Toggle on={rules.booking_enabled} onClick={() => setRule('booking_enabled', !rules.booking_enabled)} />
            </Row>
            <Row label="Time slot interval" hint="How far apart the start times offered to customers are">
              <select value={rules.booking_slot_interval_min} onChange={e => setRule('booking_slot_interval_min', +e.target.value)} className={INPUT}>
                {INTERVALS.map(m => <option key={m} value={m}>Every {m} minutes</option>)}
              </select>
            </Row>
            <Row label="Default lunch break" hint="Length used when staff add a lunch break on the calendar. They can make it longer or shorter each time.">
              <select value={rules.lunch_duration_min} onChange={e => setRule('lunch_duration_min', +e.target.value)} className={INPUT}>
                {[15, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{m} minutes</option>)}
              </select>
            </Row>
            <Row label="Cleanup time between clients" hint="Gap kept free after each online booking before the same tech's next client. Not added between services for the same person.">
              <select value={rules.booking_cleanup_min} onChange={e => setRule('booking_cleanup_min', +e.target.value)} className={INPUT}>
                {CLEANUPS.map(m => <option key={m} value={m}>{m === 0 ? 'None' : `${m} minutes`}</option>)}
              </select>
            </Row>
            <Row label="Minimum notice" hint="Customers can't book closer to the start time than this">
              <select value={rules.booking_min_notice_min} onChange={e => setRule('booking_min_notice_min', +e.target.value)} className={INPUT}>
                {NOTICE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Row>
            <Row label="Book up to" hint="How far ahead customers can book">
              <select value={rules.booking_max_advance_days} onChange={e => setRule('booking_max_advance_days', +e.target.value)} className={INPUT}>
                {ADVANCE.map(([v, l]) => <option key={v} value={v}>{l} ahead</option>)}
              </select>
            </Row>
            <Row label="Cancel / reschedule cutoff" hint="Customers can change their booking online until this many hours before">
              <div className="flex items-center gap-2">
                <input
                  type="number" min="0" max="168" step="1"
                  value={rules.booking_cancel_cutoff_hours}
                  onChange={e => setRule('booking_cancel_cutoff_hours', Math.max(0, parseInt(e.target.value) || 0))}
                  className={`${INPUT} w-24`}
                />
                <span className="text-sm text-gray-500">hours</span>
              </div>
            </Row>
          </Section>

          <Section
            icon={Users}
            title="Groups & approval"
          >
            <Row label="Maximum group size" hint="Most people one customer can book for at once (including themselves)">
              <select value={rules.booking_max_group_size} onChange={e => setRule('booking_max_group_size', +e.target.value)} className={INPUT}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                  <option key={n} value={n}>{n === 1 ? '1 (no groups)' : `${n} people`}</option>
                ))}
              </select>
            </Row>
            <Row
              label="Approval needed above"
              hint="Online bookings worth more than this (before tax) wait for an owner or manager to approve. 0 = never."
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
                Bookings over {fmt(rules.booking_approval_threshold)} will show as <strong>Pending approval</strong> on the calendar.
                The time stays held until you approve or decline.
              </p>
            )}
          </Section>

          <Section icon={Mail} title="Customer emails">
            <Row label="Send confirmation emails" hint="Coming later — needs an email address on your salon's domain">
              <Toggle on={false} disabled onClick={() => {}} />
            </Row>
          </Section>

          <div>
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700"
            >
              {saved ? <><Check size={16} /> Saved</> : 'Save booking rules'}
            </button>
            {error && <p className="text-sm text-red-600 text-center mt-2">{error}</p>}
          </div>
        </form>

        {/* ── Services ── */}
        <Section
          icon={Clock}
          title="Services on the booking page"
          desc="Use the arrows to set the order customers see: categories become the tabs (top = first tab), services are listed top to bottom. Use the longest time any tech takes. Changes save straight away. Tap the tech count to choose who can do a service."
        >
          {orderError && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{orderError}</p>}
          {categories.length === 0 && <p className="text-sm text-gray-400">No active services.</p>}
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
                  <span className="text-[11px] text-gray-400">{ci === 0 ? 'First tab' : `Tab ${ci + 1}`}</span>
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
                        <p className="text-xs text-gray-500">{svc.price > 0 ? fmt(svc.price) : 'Custom price'}</p>
                      </div>
                      <select
                        value={svc.duration_min ?? 30}
                        onChange={e => updateService(svc.id, { duration_min: +e.target.value })}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                        title="Duration"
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
                        {count === 0 ? <span className="flex items-center gap-1"><AlertTriangle size={12} /> No techs</span>
                          : `${count} tech${count === 1 ? '' : 's'}`}
                      </button>
                      <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={svc.bookable_online ?? true}
                          onChange={e => updateService(svc.id, { bookable_online: e.target.checked })}
                          className="rounded"
                        />
                        Online
                      </label>
                      <button
                        type="button"
                        onClick={() => setEditingDesc(d => (d === svc.id ? null : svc.id))}
                        className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg border ${
                          svc.description ? 'border-pink-200 bg-pink-50 text-pink-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                        }`}
                        title={svc.description || 'Add a description for the booking page'}
                      >
                        <FileText size={12} /> {svc.description ? 'Description' : 'Add description'}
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
          title="Salon closed dates"
          desc="Holidays and other days the whole salon is closed. Nobody can be booked on these days."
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
              <label className="block text-xs text-gray-500 mb-1">From</label>
              <input type="date" value={newClosure.startDate} min={torontoToday()}
                onChange={e => setNewClosure(n => ({ ...n, startDate: e.target.value }))} className={INPUT} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">To (optional)</label>
              <input type="date" value={newClosure.endDate} min={newClosure.startDate || torontoToday()}
                onChange={e => setNewClosure(n => ({ ...n, endDate: e.target.value }))} className={INPUT} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs text-gray-500 mb-1">Reason</label>
              <input value={newClosure.reason} placeholder="e.g. Christmas Day"
                onChange={e => setNewClosure(n => ({ ...n, reason: e.target.value }))} className={`${INPUT} w-full`} />
            </div>
            <button type="submit" className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
              <Plus size={15} /> Add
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
        placeholder="e.g. Long-lasting gel polish with cuticle care and a relaxing hand massage. Lasts 2–3 weeks."
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
      />
      <div className="flex items-center gap-2 mt-1">
        <span className="text-[11px] text-gray-400 flex-1">Shown to clients on the booking page only · {text.length}/{DESC_MAX}</span>
        <button type="button" onClick={onClose} className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1">Cancel</button>
        <button type="button" onClick={save} disabled={state.saving}
          className="text-xs font-medium bg-pink-600 text-white rounded-lg px-3 py-1 hover:bg-pink-700 disabled:opacity-50">
          {state.saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      {state.error && <p className="text-xs text-red-600 mt-1">{state.error}</p>}
    </div>
  )
}

function OrderArrows({ label, onUp, onDown }) {
  const cls = 'p-0.5 rounded text-gray-400 hover:text-pink-600 hover:bg-white disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-gray-400'
  return (
    <span className="flex flex-col shrink-0">
      <button type="button" disabled={!onUp} onClick={onUp ?? undefined} className={cls} aria-label={`Move ${label} up`}><ChevronUp size={15} /></button>
      <button type="button" disabled={!onDown} onClick={onDown ?? undefined} className={cls} aria-label={`Move ${label} down`}><ChevronDown size={15} /></button>
    </span>
  )
}

function PublicLink({ label, path }) {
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
          {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
        </button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 shrink-0 rounded-lg px-3 py-2 text-sm font-medium border border-gray-300 text-gray-700 hover:bg-gray-50"
          title="Open in a new tab"
        >
          <ExternalLink size={14} /> <span className="hidden sm:inline">Open</span>
        </a>
      </div>
    </div>
  )
}

function ServiceTechsModal({ service, techs, selected, onClose, onSave }) {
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
          <h3 className="font-semibold text-gray-900">Who can do {service.name}?</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4">Only ticked techs are offered for this service, including for "Any available".</p>
        <div className="flex justify-end gap-3 text-xs mb-2">
          <button className="text-pink-600 hover:underline" onClick={() => setIds(new Set(techs.map(t => t.id)))}>Select all</button>
          <button className="text-gray-500 hover:underline" onClick={() => setIds(new Set())}>Clear</button>
        </div>
        <div className="flex flex-col gap-1 max-h-72 overflow-y-auto mb-4">
          {techs.map(t => (
            <label key={t.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
              <input type="checkbox" checked={ids.has(t.id)} onChange={() => toggle(t.id)} className="rounded" />
              {t.name}
            </label>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">Cancel</button>
          <button onClick={save} disabled={saving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
