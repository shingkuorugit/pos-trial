import { useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { VOID_REASONS } from '../../utils/voidReasons.mjs'
import { stepSizes } from '../../utils/viewSize.mjs'
import CodeStep from './CodeStep.jsx'

/**
 * Cancel / undo at the checkout: (owner void code) → why (4 big tiles) → onDone(reasonText).
 * needCode = false skips the code (the free first minute of "Undo last sale").
 * onDone may throw; the message is shown and the person can try again.
 */
export default function VoidFlow({ title, needCode, codeSet, onDone, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  const [unlocked, setUnlocked] = useState(!needCode)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  if (!unlocked) {
    return (
      <CodeStep view={view} codeSet={codeSet} verify={db.verifyVoidCode} title={t.wk_voidCode} notSetText={t.wk_voidCodeNotSet}
        onCancel={onCancel} onOk={() => setUnlocked(true)} />
    )
  }

  async function choose(reason) {
    if (busy) return
    setBusy(true); setErr('')
    try { await onDone(reason.text) } catch (e) { setErr(`${t.wk_voidFailed} (${e.message || e})`); setBusy(false) }
  }

  return (
    <div className={`mx-auto max-w-2xl flex flex-col ${z.gap}`}>
      <h2 className={`text-center ${z.title} font-bold text-gray-900`}>{title}</h2>
      <p className="text-center text-xl font-semibold text-gray-600">{t.wk_voidWhy}</p>
      <div className={`grid grid-cols-2 ${z.gap}`}>
        {VOID_REASONS.map(r => (
          <button key={r.key} type="button" disabled={busy} onClick={() => choose(r)}
            className={`${z.btn} min-h-20 rounded-3xl border-2 border-gray-200 bg-white p-3 font-bold text-gray-900 disabled:opacity-40 hover:bg-red-50 hover:border-red-400 active:bg-red-50 active:border-red-400 select-none`}>
            {t[`wk_reason_${r.key}`]}
          </button>
        ))}
      </div>
      {err && <p className="text-center text-xl font-semibold text-red-600">{err}</p>}
      <button type="button" disabled={busy} onClick={onCancel}
        className={`${z.btn} rounded-2xl border-2 border-gray-300 bg-white font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100`}>{t.wk_back}</button>
    </div>
  )
}
