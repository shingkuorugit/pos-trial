import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import CheckinQr from '../../components/CheckinQr.jsx'
import { confirmHoursChange } from '../../lib/hoursWarning.js'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { formatDateLabel } from '../../utils/schedule.mjs'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import { SetupReviewBanner } from '../../components/SetupReview.jsx'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import { normalizeGtmId } from '../../utils/tracking.mjs'
import {
  CalendarClock, Check, Clock, Users, Mail, CalendarX, Plus, Trash2,
  ToggleLeft, ToggleRight, Link2, Copy, ExternalLink, BarChart3,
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

const DEFAULTS = {
  booking_enabled: false,
  booking_slot_interval_min: 15,
  booking_cleanup_min: 5,
  lunch_duration_min: 30,
  booking_min_notice_min: 0,
  booking_max_advance_days: 60,
  booking_cancel_cutoff_hours: 24,
  booking_cancel_anytime: false,
  flexible_any: false,
  split_offer: false,
  waitlist_enabled: false,
  self_checkin_enabled: false,
  waitlist_offer_minutes: 15,
  waitlist_max_offers: 2,
  booking_approval_threshold: 0,
  booking_max_group_size: 4,
  booking_email_confirmations: false,
}

const BOOL_KEYS = ['booking_enabled', 'booking_email_confirmations', 'booking_cancel_anytime', 'flexible_any', 'split_offer', 'waitlist_enabled', 'self_checkin_enabled']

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
  const [savedRules, setSavedRules] = useState(DEFAULTS) // last saved, for the Save bar
  const [saveState, runSave] = useSaveStatus()
  const [loadError, setLoadError] = useState('')


  // Google Tag Manager container ID (booking conversion tracking) — saved with the Save bar
  const [gtm, setGtm] = useState('')
  const [savedGtm, setSavedGtm] = useState('')

  const [closures, setClosures] = useState([])
  const [newClosure, setNewClosure] = useState({ startDate: '', endDate: '', reason: '' })
  const [closureError, setClosureError] = useState('')

  useEffect(() => {
    Promise.all([
      db.getSettings(), db.getTimeOff(null, torontoToday()),
    ]).then(([settings, closed]) => {
      const r = { ...DEFAULTS }
      for (const k of Object.keys(DEFAULTS)) {
        if (settings[k] !== undefined && settings[k] !== null) {
          r[k] = BOOL_KEYS.includes(k) ? asBool(settings[k]) : Number(settings[k])
        }
      }
      setRules(r)
      setSavedRules(r)
      const g = normalizeGtmId(settings.gtm_id)
      setGtm(g); setSavedGtm(g)
      setClosures(closed)
      setLoading(false)
    }).catch(err => { setLoadError(err.message); setLoading(false) })
  }, [])

  function setRule(key, value) { setRules(r => ({ ...r, [key]: value })) }
  const gtmClean = gtm.trim().toUpperCase()
  const gtmValid = !gtmClean || !!normalizeGtmId(gtmClean)
  const gtmDirty = gtmClean !== savedGtm
  const rulesDirty = Object.keys(rules).some(k => rules[k] !== savedRules[k]) || gtmDirty

  function saveRules(e) {
    e?.preventDefault()
    if (!rulesDirty) return
    const snapshot = rules
    const gtmSnapshot = gtmClean
    return runSave(async () => {
      if (!gtmValid) throw new Error(t.tr_invalid)
      try { await db.updateSettings({ ...snapshot, gtm_id: gtmSnapshot }) } catch (err) { throw new Error(err.message || t.ad_saveFailed, { cause: err }) }
      setSavedRules(snapshot)
      setGtm(gtmSnapshot); setSavedGtm(gtmSnapshot)
    })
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
      const added = { tech_id: null, start_date: startDate, end_date: endDate, reason: reason || null }
      if (!await confirmHoursChange(sd => ({ ...sd, timeOff: [...sd.timeOff, added] }), t)) return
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

  return (
    <div className="max-w-3xl mx-auto">
      <SetupReviewBanner area="booking" />
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold text-gray-900">{t.nav_setBooking}</h1>
        <a href="/book" target="_blank" rel="noopener noreferrer" className="text-sm text-pink-600 hover:underline inline-flex items-center gap-1">{t.link_previewBooking} <ExternalLink size={13} /></a>
      </div>
      <p className="text-sm text-gray-500 mt-0.5 mb-6">
        {t.as_intro}{' '}
        {t.as_introA} <Link to="/staff-hours" className="text-pink-600 hover:underline">{t.ad_linkShifts}</Link> {t.as_introB}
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
            <Row label={t.as_cancelAny} hint={rules.booking_cancel_anytime ? t.as_cancelAnyOnH : t.as_cancelAnyOffH}>
              <Toggle on={rules.booking_cancel_anytime} onClick={() => setRule('booking_cancel_anytime', !rules.booking_cancel_anytime)} />
            </Row>
            <Row label={t.as_flexAny} hint={rules.flexible_any ? t.as_flexAnyOnH : t.as_flexAnyOffH}>
              <Toggle on={rules.flexible_any} onClick={() => setRule('flexible_any', !rules.flexible_any)} />
            </Row>
            <Row label={t.as_splitOffer} hint={rules.split_offer ? t.as_splitOfferOnH : t.as_splitOfferOffH}>
              <Toggle on={rules.split_offer} onClick={() => setRule('split_offer', !rules.split_offer)} />
            </Row>
            <Row label={t.as_checkin} hint={rules.self_checkin_enabled ? t.as_checkinOnH : t.as_checkinOffH}>
              <Toggle on={rules.self_checkin_enabled} onClick={() => setRule('self_checkin_enabled', !rules.self_checkin_enabled)} />
            </Row>
            {rules.self_checkin_enabled && <CheckinQr t={t} />}
            <Row label={t.as_waitlist} hint={rules.waitlist_enabled ? t.as_waitlistOnH : t.as_waitlistOffH}>
              <Toggle on={rules.waitlist_enabled} onClick={() => setRule('waitlist_enabled', !rules.waitlist_enabled)} />
            </Row>
            {rules.waitlist_enabled && (
              <>
                <Row label={t.as_wlMinutes} hint={t.as_wlMinutesH}>
                  <input type="number" min="5" max="1440" step="5" value={rules.waitlist_offer_minutes}
                    onChange={e => setRule('waitlist_offer_minutes', Math.min(1440, Math.max(5, parseInt(e.target.value) || 15)))} className={`${INPUT} w-24`} />
                </Row>
                <Row label={t.as_wlMax} hint={t.as_wlMaxH}>
                  <input type="number" min="1" max="10" step="1" value={rules.waitlist_max_offers}
                    onChange={e => setRule('waitlist_max_offers', Math.min(10, Math.max(1, parseInt(e.target.value) || 2)))} className={`${INPUT} w-24`} />
                </Row>
              </>
            )}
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

          <Section icon={Mail} title={t.as_emails} desc={t.as_emailsMoved}>
            <Link to="/admin/emails" className="inline-flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50">
              <Mail size={14} /> {t.as_emailsOpen}
            </Link>
          </Section>

          {/* ── Conversion tracking (Google Tag Manager) ── */}
          <Section icon={BarChart3} title={t.tr_title} desc={t.tr_desc}>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="gtm-id">{t.tr_label}</label>
            <div className="flex flex-wrap items-center gap-2">
              <input id="gtm-id" value={gtm} onChange={e => setGtm(e.target.value)} placeholder="GTM-XXXXXXX" spellCheck={false} autoCapitalize="characters"
                className={`${INPUT} w-48 font-mono uppercase ${gtmValid ? '' : 'border-red-400'}`} />
              {savedGtm
                ? <span className="text-xs font-medium text-green-700 bg-green-50 px-2 py-1 rounded-full">{t.tr_on}</span>
                : <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-1 rounded-full">{t.tr_off}</span>}
            </div>
            {!gtmValid && <p className="text-xs text-red-600 mt-1">{t.tr_invalid}</p>}

            <details className="mt-4 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              <summary className="cursor-pointer font-medium text-gray-800">{t.tr_howTitle}</summary>
              <div className="mt-3 flex flex-col gap-3 text-[13px] leading-relaxed">
                <div>
                  <p className="font-semibold text-gray-800">{t.tr_whatTitle}</p>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    <li>{t.tr_what1}</li>
                    <li>{t.tr_what2}</li>
                    <li>{t.tr_what3}</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-gray-800">{t.tr_eventTitle}</p>
                  <pre className="mt-1 bg-white border border-gray-200 rounded-lg p-3 text-xs overflow-x-auto">{`{
  event: 'booking_complete',
  booking_id: 'K7PQ2MXR',   // booking ID (8 characters)
  service: 'Gel Manicure, Spa Pedicure',
  value: 100,               // services before tax; "TBD" prices count as 0
  currency: 'CAD'
}`}</pre>
                  <p className="mt-1">{t.tr_eventNote}</p>
                </div>
                <div>
                  <p className="font-semibold text-gray-800">{t.tr_setupTitle}</p>
                  <ol className="list-decimal pl-5 mt-1 space-y-0.5">
                    <li>{t.tr_setup1}</li>
                    <li>{t.tr_setup2}</li>
                    <li>{t.tr_setup3}</li>
                    <li>{t.tr_setup4}</li>
                  </ol>
                </div>
                <div>
                  <p className="font-semibold text-gray-800">{t.tr_testTitle}</p>
                  <ol className="list-decimal pl-5 mt-1 space-y-0.5">
                    <li>{t.tr_test1}</li>
                    <li>{t.tr_test2}</li>
                    <li>{t.tr_test3}</li>
                  </ol>
                </div>
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{t.tr_trust}</p>
              </div>
            </details>
          </Section>

          {/* Enter key saves; the floating Save bar is the button. */}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>

        {/* ── Services now live on Admin → Services (one menu for POS + booking) ── */}
        <Section icon={Clock} title={t.as_svcTitle} desc={t.as_svcMoved}>
          <Link to="/admin/services" className="inline-flex items-center gap-1.5 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
            {t.as_svcOpen}
          </Link>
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

      {loadError && <p className="text-sm text-red-600 text-center mt-3">{loadError}</p>}

      <SaveBar dirty={rulesDirty} {...saveState} onSave={() => saveRules()} onDiscard={() => { setRules(savedRules); setGtm(savedGtm) }} />
    </div>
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
