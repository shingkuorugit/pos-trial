import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { db } from '../lib/db.js'
import { toast } from './Toast.jsx'
import { SUGGEST_FAIR, SUGGEST_WAIT, suggestModeOf } from '../utils/waitTime.mjs'
import { useLanguage } from '../context/LanguageContext'

const OPTIONS = [
  { value: SUGGEST_FAIR, label: 'rot_fairLabel', desc: 'rot_fairDesc' },
  { value: SUGGEST_WAIT, label: 'rot_waitLabel', desc: 'rot_waitDesc' },
]

/**
 * Admin → Settings → Turn rotation: who the app suggests for "any tech" — on the calendar,
 * the walk-in board, the walk-in checkout and online booking.
 * Saves app_settings.tech_suggest_mode at once (owner only; the page is behind AdminGuard).
 */
export default function StaffRecommendation({ onModeChange }) {
  const { t } = useLanguage()
  const [mode, setModeState] = useState(null)
  const setMode = m => { setModeState(m); onModeChange?.(m) }
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    db.getSettings().then(s => setMode(suggestModeOf(s.tech_suggest_mode))).catch(() => setMode(SUGGEST_FAIR))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function choose(value) {
    if (value === mode || busy) return
    const before = mode
    setMode(value); setBusy(true)
    try {
      await db.updateSettings({ tech_suggest_mode: value })
      toast(t.rot_recSaved)
    } catch (err) {
      setMode(before)
      toast(err.message || t.rot_saveFailed, 'error')
    }
    setBusy(false)
  }

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5 mb-10">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Sparkles size={16} className="text-pink-600" /> {t.rot_recTitle}</h2>
      <p className="text-sm text-gray-500 mt-1 mb-4">{t.rot_recDesc}</p>
      {mode == null
        ? <p className="text-sm text-gray-400">{t.loading}</p>
        : (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={t.rot_recTitle}>
            {OPTIONS.map(o => {
              const on = mode === o.value
              return (
                <button key={o.value} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => choose(o.value)}
                  className={`text-left rounded-lg border px-4 py-3 transition-colors disabled:opacity-60 ${on ? 'border-pink-500 bg-pink-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  <span className="flex items-center gap-2">
                    <span className={`w-4 h-4 rounded-full border-2 shrink-0 ${on ? 'border-pink-600 bg-pink-600 ring-2 ring-white ring-inset' : 'border-gray-300'}`} />
                    <span className="text-sm font-semibold text-gray-900">{t[o.label]}</span>
                  </span>
                  <span className="block text-xs text-gray-600 mt-1 ml-6 leading-relaxed">{t[o.desc]}</span>
                </button>
              )
            })}
          </div>
        )}
    </section>
  )
}
