import { useState } from 'react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import NumberPad from './NumberPad.jsx'

/** The shared access code (4–8 digits) for price changes and discounts. */
export default function CodeStep({ codeSet, onOk, onCancel, verify = db.verifyAccessCode, title, notSetText, view = 'medium' }) {
  const { t } = useLanguage()
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const back = 'min-h-14 rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100'

  if (!codeSet) {
    return (
      <div className="mx-auto max-w-md flex flex-col gap-6 text-center">
        <p className="text-3xl font-bold text-gray-900">{notSetText ?? t.wk_codeNotSet}</p>
        <button type="button" onClick={onCancel} className={back}>{t.wk_back}</button>
      </div>
    )
  }

  async function check() {
    if (busy || code.length < 4) return
    setBusy(true)
    try {
      const r = await verify(code)
      if (r.ok) { onOk(); return }
      setMsg(r.locked ? t.wk_pinLocked : t.wk_wrongCode)
    } catch (e) { setMsg(e.message) }
    setCode(''); setBusy(false)
  }

  return (
    <div className="mx-auto max-w-xs flex flex-col items-center gap-3">
      <h2 className="text-2xl font-bold text-gray-900 text-center">{title ?? t.wk_accessCode}</h2>
      <div className="flex gap-3 h-6 items-center">
        {Array.from({ length: Math.max(4, code.length) }, (_, i) => (
          <span key={i} className={`w-6 h-6 rounded-full border-2 ${i < code.length ? 'bg-pink-600 border-pink-600' : 'border-gray-300'}`} />
        ))}
      </div>
      <p className="h-6 text-base font-semibold text-red-600">{msg}</p>
      <NumberPad view={view} decimal={false} onEnter={check} onKey={k => { setMsg(''); setCode(c => pressKey(c, k, { decimal: false, maxLen: 8 })) }} className="w-full" />
      <div className="grid grid-cols-2 gap-2 w-full sticky bottom-0 bg-gray-50 pt-1 pb-1">
        <button type="button" onClick={onCancel} className={back}>{t.wk_back}</button>
        <button type="button" disabled={code.length < 4 || busy} onClick={check}
          className="min-h-14 rounded-2xl bg-green-600 text-white text-2xl font-bold disabled:opacity-40 disabled:pointer-events-none hover:bg-green-700 active:bg-green-700">{busy ? '…' : t.wk_ok}</button>
      </div>
    </div>
  )
}
