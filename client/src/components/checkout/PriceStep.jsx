import { useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { quickPricesOf } from '../../utils/fairDay.js'
import { fmt } from '../../utils/calculations.js'
import { fill } from '../../utils/adminTranslations.js'
import NumberPad from './NumberPad.jsx'

/** Price for a service that has no fixed price: one-tap quick prices, or type an amount. */
export default function PriceStep({ service, title, onPrice, onCancel, view = 'medium' }) {
  const { t, svcName } = useLanguage()
  const [val, setVal] = useState('')
  const quick = quickPricesOf(service)
  const amount = parseFloat(val)

  return (
    <div className="mx-auto max-w-sm flex flex-col gap-3">
      <h2 className="text-2xl font-bold text-gray-900 text-center">{title ?? fill(t.wk_enterPrice, { name: svcName(service) })}</h2>
      {quick.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {quick.map(p => (
            <button key={p} type="button" onClick={() => onPrice(p)}
              className="min-h-16 rounded-2xl bg-pink-600 text-white text-2xl font-bold hover:bg-pink-700 active:bg-pink-700">{fmt(p)}</button>
          ))}
        </div>
      )}
      {quick.length > 0 && <p className="text-center text-lg text-gray-500">{t.wk_otherAmount}</p>}
      <div className="rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-right text-4xl font-bold text-gray-900 min-h-16">
        {val ? `$${val}` : <span className="text-gray-300">$0</span>}
      </div>
      <NumberPad view={view} onKey={k => setVal(v => pressKey(v, k))} onEnter={() => { if (amount > 0) onPrice(amount) }} />
      <div className="grid grid-cols-2 gap-2 sticky bottom-0 bg-gray-50 pt-1 pb-1">
        <button type="button" onClick={onCancel}
          className="min-h-14 rounded-2xl border-2 border-gray-300 text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100">{t.wk_cancel}</button>
        <button type="button" disabled={!(amount > 0)} onClick={() => onPrice(amount)}
          className="min-h-14 rounded-2xl bg-green-600 text-white text-2xl font-bold disabled:opacity-40 disabled:pointer-events-none hover:bg-green-700 active:bg-green-700">{t.wk_ok}</button>
      </div>
    </div>
  )
}
