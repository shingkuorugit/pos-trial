import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, ChevronDown, ChevronUp, AlertTriangle, Rocket, EyeOff } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { useSetupReview } from '../hooks/useSetupReview.js'
import { fill } from '../utils/adminTranslations.js'
import { toast } from './Toast.jsx'

// Owner's "get your salon ready" checklist. Every step ticks itself off from
// real data (nothing to tick by hand), links straight to where it's done, and
// the CRM-import "please check" notes are listed here too. Read-only apart
// from the Hide switch (app_settings.setup_checklist_hidden).

const REVIEW_LINKS = { techs: '/admin/techs', services: '/admin/services', shifts: '/staff-hours', booking: '/admin/appointments' }

/** Pure: status data → { essential: [...], optional: [...] } steps. */
export function buildSteps(d, t) {
  const s = d.settings ?? {}
  const activeTechs = (d.techs ?? []).filter(x => x.is_active)
  const activeServices = (d.services ?? []).filter(x => x.is_active)
  const catByName = new Map((d.categories ?? []).map(c => [c.name, c]))
  const pureAddon = svc => { const c = catByName.get(svc.category); return !!c?.is_addon && !c?.also_main }
  const techIds = new Set(activeTechs.map(x => x.id))
  const withHours = new Set((d.patterns ?? []).map(p => p.tech_id))
  const bookable = activeServices.filter(x => (x.bookable_online ?? true) && !pureAddon(x))
  const servedBy = id => (d.techServices ?? []).some(r => r.service_id === id && techIds.has(r.tech_id))
  const noTech = d.techServices == null ? [] : bookable.filter(x => !servedBy(x.id))
  const techNoSvc = d.techServices == null ? [] : activeTechs.filter(x => !d.techServices.some(r => r.tech_id === x.id))
  const missingHours = d.patterns == null ? [] : activeTechs.filter(x => !withHours.has(x.id))
  const unknown = v => v == null

  const essential = [
    { key: 'salon', to: '/admin/settings', done: !!String(s.salon_name ?? '').trim() && Number(s.tax_rate) > 0 },
    { key: 'services', to: '/admin/services', done: activeServices.length > 0, n: activeServices.length },
    { key: 'techs', to: '/admin/techs', done: activeTechs.length > 0, n: activeTechs.length },
    { key: 'hours', to: '/staff-hours', done: !unknown(d.patterns) && activeTechs.length > 0 && missingHours.length === 0,
      left: missingHours.map(x => x.name) },
    { key: 'whoDoes', to: '/admin/services', done: !unknown(d.techServices) && bookable.length > 0 && noTech.length === 0 && techNoSvc.length === 0,
      left: [...noTech.map(x => x.name), ...techNoSvc.map(x => x.name + ' (no services)')] },
    { key: 'logins', to: '/admin/logins', done: (d.logins ?? 0) >= 2 },
  ]
  const optional = [
    { key: 'booking', to: '/admin/appointments', done: String(s.booking_enabled) === 'true' },
    { key: 'notify', to: '/admin/emails', done: (() => { try { return JSON.parse(s.notify_emails || '[]').length > 0 } catch { return false } })() },
    { key: 'emailDetails', to: '/admin/emails', done: !!String(s.salon_address ?? '').trim() },
    { key: 'clients', to: '/clients', done: (d.clients ?? 0) > 0 },
  ]
  for (const step of [...essential, ...optional]) {
    step.label = t['sc_' + step.key]
    step.hint = t['sc_' + step.key + 'H']
  }
  return { essential, optional }
}

/**
 * variant 'full' (Admin → Settings): always shown unless hidden, collapsed once done.
 * variant 'nudge' (Today): only while essentials are unfinished.
 */
export default function SetupChecklist({ variant = 'full' }) {
  const { t } = useLanguage()
  const review = useSetupReview()
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null) // null = auto (open while unfinished)

  const load = useCallback(() => { db.getSetupStatus().then(setData).catch(() => {}) }, [])
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  if (!data) return null
  const hidden = data.settings?.setup_checklist_hidden === 'true'
  const { essential, optional } = buildSteps(data, t)
  const done = essential.filter(x => x.done).length
  const complete = done === essential.length
  const reviewAreas = Object.entries(review).filter(([, notes]) => notes?.length)

  async function setHidden(v) {
    try {
      await db.updateSettings({ setup_checklist_hidden: v ? 'true' : 'false' })
      setData(d => ({ ...d, settings: { ...d.settings, setup_checklist_hidden: v ? 'true' : 'false' } }))
      toast(v ? t.sc_hiddenToast : t.sb_saved)
    } catch (err) { toast(err.message, 'error') }
  }

  if (variant === 'nudge' && (complete || hidden) && !reviewAreas.length) return null
  if (hidden) {
    return variant === 'full'
      ? <button type="button" onClick={() => setHidden(false)} className="text-xs text-gray-500 hover:text-pink-700 hover:underline mb-4">{t.sc_show}</button>
      : null
  }

  const isOpen = open ?? !complete
  const pct = Math.round((done / essential.length) * 100)

  return (
    <div className="bg-white rounded-xl border border-pink-200 mb-6 overflow-hidden">
      <button type="button" onClick={() => setOpen(!isOpen)} className="w-full text-left px-5 py-4 flex items-center gap-3">
        <Rocket size={18} className="text-pink-600 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900">{complete ? t.sc_titleDone : t.sc_title}</p>
          <div className="flex items-center gap-2 mt-1.5">
            <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${complete ? 'bg-green-500' : 'bg-pink-500'}`} style={{ width: `${pct}%` }} />
            </div>
            <span className="text-xs text-gray-500 shrink-0">{fill(t.sc_progress, { a: done, b: essential.length })}</span>
          </div>
          {reviewAreas.length > 0 && (
            <p className="text-xs text-amber-700 mt-1.5 flex items-center gap-1"><AlertTriangle size={12} /> {t.sc_reviewShort}</p>
          )}
        </div>
        {isOpen ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
      </button>

      {isOpen && (
        <div className="border-t border-gray-100 px-5 py-4 flex flex-col gap-4">
          <StepList title={t.sc_essential} steps={essential} t={t} />
          <StepList title={t.sc_optional} steps={optional} t={t} />

          {reviewAreas.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
              <p className="text-sm font-semibold text-amber-900 flex items-center gap-1.5"><AlertTriangle size={15} className="text-amber-500" /> {t.sc_reviewTitle}</p>
              <p className="text-xs text-amber-800 mt-0.5 mb-2">{t.sc_reviewHint}</p>
              <ul className="flex flex-col gap-1">
                {reviewAreas.map(([area, notes]) => (
                  <li key={area}>
                    <Link to={REVIEW_LINKS[area] ?? '/admin/settings'} className="text-sm text-amber-900 underline hover:text-amber-700">
                      {t['sc_area_' + area] ?? area}
                    </Link>
                    <span className="text-xs text-amber-700"> · {fill(t.sc_notesN, { n: notes.length })}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {variant === 'full' && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setHidden(true)} className="text-xs text-gray-400 hover:text-gray-700 inline-flex items-center gap-1">
                <EyeOff size={12} /> {t.sc_hide}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function StepList({ title, steps, t }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{title}</p>
      <ol className="flex flex-col gap-1">
        {steps.map(step => (
          <li key={step.key}>
            <Link to={step.to} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-pink-50 group">
              {step.done
                ? <CheckCircle2 size={18} className="text-green-500 shrink-0 mt-0.5" />
                : <Circle size={18} className="text-gray-300 shrink-0 mt-0.5" />}
              <span className="min-w-0">
                <span className={`text-sm font-medium ${step.done ? 'text-gray-500' : 'text-gray-900 group-hover:text-pink-700'}`}>
                  {step.label}{step.done && step.n ? ` (${step.n})` : ''}
                </span>
                {!step.done && <span className="block text-xs text-gray-500">{step.hint}</span>}
                {!step.done && step.left?.length > 0 && (
                  <span className="block text-xs text-amber-700">{fill(t.sc_stillMissing, { x: step.left.slice(0, 4).join(', ') + (step.left.length > 4 ? '…' : '') })}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  )
}
