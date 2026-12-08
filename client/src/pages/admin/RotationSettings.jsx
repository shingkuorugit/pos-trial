import { useEffect, useState } from 'react'
import { ListOrdered, Loader2, RotateCcw } from 'lucide-react'
import { db } from '../../lib/db.js'
import { toast } from '../../components/Toast.jsx'
import Switch from '../../components/Switch.jsx'
import StaffRecommendation from '../../components/StaffRecommendation.jsx'
import { ROTATION_DEFAULTS, ROTATION_KEYS, rotationOptionsOf, SUGGEST_WAIT, turnSystemOn } from '../../utils/waitTime.mjs'
import { useLanguage } from '../../context/LanguageContext'

const INPUT = 'w-24 border border-gray-300 rounded-lg px-3 py-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500'

/**
 * Settings → Turn rotation (owner only).
 * Which staff recommendation the salon uses, and the rules of the wait-time
 * rotation ("Accumulated wait time Minus service time" — utils/waitTime.mjs).
 * Saved in app_settings (rotation_* keys); missing keys use ROTATION_DEFAULTS.
 */
export default function RotationSettings() {
  const { t } = useLanguage()
  const [mode, setMode] = useState(null)
  const [saved, setSaved] = useState(null)   // options as stored
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [turnOn, setTurnOn] = useState(null)   // the on/off switch (null = loading)

  useEffect(() => {
    db.getSettings().then(s => { const o = rotationOptionsOf(s); setSaved(o); setDraft(o); setTurnOn(turnSystemOn(s)) })
      .catch(() => { setSaved(ROTATION_DEFAULTS); setDraft(ROTATION_DEFAULTS); setTurnOn(false) })
  }, [])

  async function toggleTurn(v) {
    const before = turnOn
    setTurnOn(v)
    try { await db.updateSettings({ turn_system: v ? 'true' : 'false' }); toast(t.rot_switchSaved) }
    catch (err) { setTurnOn(before); toast(err.message || t.rot_saveFailed, 'error') }
  }

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }))
  const dirty = draft && saved && Object.keys(ROTATION_DEFAULTS).some(k => String(draft[k]) !== String(saved[k]))
  const isDefault = draft && Object.keys(ROTATION_DEFAULTS).every(k => String(draft[k]) === String(ROTATION_DEFAULTS[k]))

  async function save() {
    // Clean the numbers the same way the app reads them
    const clean = rotationOptionsOf(Object.fromEntries(Object.entries(ROTATION_KEYS).map(([k, key]) => [key, draft[k]])))
    setBusy(true)
    try {
      await db.updateSettings(Object.fromEntries(Object.entries(ROTATION_KEYS).map(([k, key]) => [key, clean[k]])))
      setSaved(clean); setDraft(clean)
      toast(t.rot_rulesSaved)
    } catch (err) {
      toast(err.message || t.rot_saveFailed, 'error')
    }
    setBusy(false)
  }

  const off = mode != null && mode !== SUGGEST_WAIT

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900">{t.rot_pageTitle}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">{t.rot_pageDesc}</p>

      <section className="bg-white rounded-xl border border-gray-200 p-5 mb-6 flex items-start gap-4">
        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-gray-800">{t.rot_switchTitle}</h2>
          <p className="text-sm text-gray-500 mt-1 leading-relaxed">{t.rot_switchDesc}</p>
        </div>
        {turnOn != null && <Switch on={turnOn} onChange={toggleTurn} title={t.rot_switchTitle} />}
      </section>

      {turnOn === false && <p className="text-sm text-gray-500 mb-10">{t.rot_offNote}</p>}

      {turnOn && <StaffRecommendation onModeChange={setMode} />}

      {turnOn && <section className={`bg-white rounded-xl border border-gray-200 p-5 mb-10 ${off ? 'opacity-60' : ''}`}>
        <h2 className="font-semibold text-gray-800 flex items-center gap-2"><ListOrdered size={16} className="text-pink-600" /> {t.rot_rulesTitle}</h2>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          {off ? t.rot_rulesOff : t.rot_rulesOn}
        </p>

        {!draft ? <p className="text-sm text-gray-400">{t.loading}</p> : (
          <div className="flex flex-col divide-y divide-gray-100">
            <Row title={t.rot_reqTitle} desc={t.rot_reqDesc}>
              <span className="flex items-center gap-1.5">
                <input type="number" min={0} max={100} step={5} value={draft.requestPct} onChange={e => set('requestPct', e.target.value)} className={INPUT} aria-label={t.rot_reqTitle} />
                <span className="text-sm text-gray-600">{t.rot_pctOfTime}</span>
              </span>
            </Row>

            <Row title={t.rot_soonTitle} desc={t.rot_soonDesc}>
              <span className="flex items-center gap-1.5">
                <input type="number" min={0} max={180} step={5} value={draft.bookedSoonMin} onChange={e => set('bookedSoonMin', e.target.value)} className={INPUT} aria-label={t.rot_soonTitle} />
                <span className="text-sm text-gray-600">{t.rot_minutes}</span>
              </span>
            </Row>

            <Row title={t.rot_checkinTitle} desc={t.rot_checkinDesc}>
              <Switch on={draft.requireCheckin} onChange={v => set('requireCheckin', v)} title={t.rot_checkinTitle} />
            </Row>

            <Row title={t.rot_earlyTitle} desc={t.rot_earlyDesc}>
              <Switch on={draft.earlyCheckinCounts} onChange={v => set('earlyCheckinCounts', v)} title={t.rot_earlyTitle} />
            </Row>

            <Row title={t.rot_breaksTitle} desc={t.rot_breaksDesc}>
              <Switch on={draft.breaksCount} onChange={v => set('breaksCount', v)} title={t.rot_breaksTitle} />
            </Row>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={save} disabled={!dirty || busy}
            className="flex items-center gap-1.5 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 disabled:opacity-40">
            {busy && <Loader2 size={14} className="animate-spin" />} {t.rot_saveRules}
          </button>
          {draft && !isDefault && (
            <button type="button" onClick={() => setDraft(ROTATION_DEFAULTS)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100">
              <RotateCcw size={14} /> {t.rot_defaults}
            </button>
          )}
        </div>
      </section>}
    </div>
  )
}

function Row({ title, desc, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">{title}</p>
        <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{desc}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
