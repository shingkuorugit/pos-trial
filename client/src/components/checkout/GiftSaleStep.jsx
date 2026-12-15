import { useEffect, useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { stepSizes } from '../../utils/viewSize.mjs'
import { resetZoom } from '../../utils/resetZoom.js'
import { nameCase } from '../../utils/textCase.mjs'
import { fmt } from '../../utils/calculations.js'
import { giftSaleError, formatPhoneDigits } from '../../utils/giftCard.mjs'
import NumberPad from './NumberPad.jsx'

/**
 * Sell a gift card, step 1 of 2 (the payment screen is step 2): the amount, then who is buying it (name + phone are both required,
 * so a lost or mis-written card can be traced). onDone({ amount, buyerName, buyerPhone }). The NUMBER is made by the database when the
 * sale is saved, after the staff PIN, so nothing here can invent one.
 */
export default function GiftSaleStep({ onDone, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  useEffect(() => resetZoom, [])
  const [part, setPart] = useState('amount')   // amount | buyer
  const [val, setVal] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const amount = parseFloat(val) || 0
  const err = giftSaleError({ amount, buyerName: name, buyerPhone: phone })
  const btn = z.btn + ' rounded-2xl font-bold disabled:opacity-40 disabled:pointer-events-none'
  const back = z.btn + ' shrink-0 rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100'
  const field = 'w-full min-h-14 rounded-2xl border-2 border-gray-300 px-4 focus:outline-none focus:border-pink-500'

  if (part === 'amount') {
    const next = () => { if (amount > 0) setPart('buyer') }
    return (
      <div className={`mx-auto ${z.wrap} flex flex-col ${z.gap} lg:h-full lg:min-h-0`}>
        <h2 className={`text-center ${z.title} font-bold text-gray-900 shrink-0`}>{t.gs_amount}</h2>
        <div className={`shrink-0 rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 text-center ${z.disp} font-bold`}>
          {val ? `$${val}` : <span className="text-gray-300">$0.00</span>}
        </div>
        <NumberPad view={view} fill onKey={k => setVal(v => pressKey(v, k))} onEnter={next} />
        <button type="button" disabled={!(amount > 0)} onClick={next} className={`${btn} shrink-0 bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.gs_next}</button>
        <button type="button" onClick={onCancel} className={back}>{t.wk_back}</button>
      </div>
    )
  }

  return (
    <div className={`mx-auto ${z.wrap} flex flex-col ${z.gap}`}>
      <h2 className={`text-center ${z.title} font-bold text-gray-900`}>{t.gs_buyer}</h2>
      <p className="text-center text-xl text-gray-600">{t.gs_buyerHint.replace('{amount}', fmt(amount))}</p>
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (!err) { resetZoom(); onDone({ amount, buyerName: name.trim(), buyerPhone: phone }) } }}>
        <label className="flex flex-col gap-1">
          <span className="text-base font-semibold text-gray-600">{t.gs_name}</span>
          <input value={name} onChange={e => setName(nameCase(e.target.value))} autoComplete="off" autoCapitalize="words" maxLength={60}
            className={field} style={{ fontSize: 'max(16px, 1.5rem)' }} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-base font-semibold text-gray-600">{t.gs_phone}</span>
          <input value={formatPhoneDigits(phone)} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="tel" autoComplete="off" maxLength={14}
            placeholder="___-___-____" className={field} style={{ fontSize: 'max(16px, 1.5rem)' }} />
        </label>
        {err && (name || phone) && <p className="text-base font-semibold text-red-600">{t[err]}</p>}
        <button type="submit" disabled={!!err} className={`${btn} bg-green-600 text-white hover:bg-green-700 active:bg-green-700`}>{t.gs_continue}</button>
      </form>
      <button type="button" onClick={() => setPart('amount')} className={back}>{t.wk_back}</button>
    </div>
  )
}
