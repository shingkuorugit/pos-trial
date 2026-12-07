import { useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { stepSizes } from '../../utils/viewSize.mjs'
import NumberPad from './NumberPad.jsx'

/** 4-digit PIN. With a tech: checks that tech's PIN. Without one: finds whose PIN it is. onOk(tech?) when correct, onCancel() to go back. */
export default function PinStep({ tech, onOk, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function press(k) {
    if (busy) return
    setMsg('')
    const next = pressKey(pin, k, { decimal: false, maxLen: 4 })
    setPin(next)
    if (next.length < 4 || k === 'back') return
    setBusy(true)
    try {
      if (tech) {
        const r = await db.verifyTechPin(tech.id, next)
        if (r.ok) { onOk(); return }
        setMsg(r.locked ? t.wk_pinLocked : t.wk_wrongPin)
      } else {
        const r = await db.identifyPin(next)
        if (r.tech) { onOk(r.tech); return }
        setMsg(r.locked ? t.wk_pinLocked : t.wk_wrongPin)
      }
    } catch (e) {
      setMsg(e.message)
    }
    setPin('')
    setBusy(false)
  }

  return (
    <div className={`mx-auto ${z.wrap} flex flex-col items-center ${z.gap} lg:h-full lg:min-h-0`}>
      <h2 className={`${z.title} font-bold text-gray-900 text-center`}>{t.wk_enterPin}</h2>
      <p className="text-lg text-gray-500">{tech ? tech.name : t.wk_collectHint}</p>
      <div className="flex gap-4 h-6 items-center" aria-live="polite">
        {[0, 1, 2, 3].map(i => (
          <span key={i} className={`w-6 h-6 rounded-full border-2 ${i < pin.length ? 'bg-pink-600 border-pink-600' : 'border-gray-300'}`} />
        ))}
      </div>
      <p className="h-6 text-base font-semibold text-red-600">{msg}</p>
      <NumberPad view={view} fill decimal={false} onKey={press} className="w-full" />
      <button type="button" onClick={onCancel} className={`${z.btn} shrink-0 w-full rounded-2xl border-2 border-gray-300 font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100`}>
        {t.wk_back}
      </button>
    </div>
  )
}
