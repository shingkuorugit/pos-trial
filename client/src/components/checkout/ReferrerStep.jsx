import { useEffect, useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { stepSizes } from '../../utils/viewSize.mjs'
import { resetZoom } from '../../utils/resetZoom.js'
import NumberPad from './NumberPad.jsx'

const showPhone = d => (d.length > 6 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d)

/**
 * "Referred by": the phone number of the client who sent this (new) client. Finds the referring client, asks to confirm,
 * and records it (db.setReferrer). The reward is paid later, when this client's first visit is paid. onDone(name).
 */
export default function ReferrerStep({ clientId, bonus, onDone, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  useEffect(() => resetZoom, [])
  const [digits, setDigits] = useState('')
  const [found, setFound] = useState(null)
  const [looking, setLooking] = useState(false)
  const [checked, setChecked] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const btn = z.btn + ' rounded-2xl font-bold disabled:opacity-40 disabled:pointer-events-none'
  const back = z.btn + ' shrink-0 rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100'

  async function press(k) {
    const next = pressKey(digits, k, { decimal: false, maxLen: 10 })
    setDigits(next); setErr(''); setFound(null)
    if (next.length !== 10) { setChecked(false); setLooking(false); return }
    setLooking(true); setChecked(false)
    const c = await db.findClientByPhone(next).catch(() => null)
    setFound(c && c.id !== clientId ? c : null); setLooking(false); setChecked(true)
  }

  async function save() {
    if (busy || !found) return
    setBusy(true); setErr('')
    try { const name = await db.setReferrer(clientId, digits); resetZoom(); onDone(name) } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <div className={`mx-auto ${z.wrap} flex flex-col ${z.gap} lg:h-full lg:min-h-0`}>
      <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.wk_referTitle}</h2>
      <p className="text-center text-xl text-gray-600 shrink-0">{t.wk_referHint.replace('{n}', bonus)}</p>
      <div className={`shrink-0 rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-center ${z.disp} font-bold tracking-wide`}>
        {digits ? showPhone(digits) : <span className="text-gray-300">___-___-____</span>}
      </div>
      {looking && <p className="text-center text-xl text-gray-500 shrink-0">{t.wk_searching}</p>}
      {checked && !found && <p className="text-center text-xl font-semibold text-red-600 shrink-0">{t.wk_referNone}</p>}
      {checked && found && (
        <button type="button" disabled={busy} onClick={save} className={`${btn} shrink-0 bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>
          {t.wk_referConfirm.replace('{name}', found.name)}
        </button>
      )}
      {err && <p className="text-center text-xl font-semibold text-red-600 shrink-0">{err}</p>}
      {!checked && <NumberPad decimal={false} fill onKey={press} view={view} />}
      {checked && <button type="button" onClick={() => press('clear')} className={`${back} shrink-0`}>{t.wk_clear}</button>}
      <button type="button" onClick={() => { resetZoom(); onCancel() }} className={back}>{t.wk_back}</button>
    </div>
  )
}
