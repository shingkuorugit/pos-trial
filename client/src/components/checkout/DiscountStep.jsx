import { useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { pressKey } from '../../utils/keypad.mjs'
import { fmt } from '../../utils/calculations.js'
import { stepSizes } from '../../utils/viewSize.mjs'
import NumberPad from './NumberPad.jsx'

/**
 * Discount for the whole sale. Top to bottom: the amount box, a $ / % toggle, the owner's
 * presets, the number pad (beside them on a wide screen), then Back / No discount / OK pinned
 * at the bottom. Sizes follow the tile size picked at the top of the checkout.
 */
export default function DiscountStep({ presets, subtotal, current, onApply, onCancel, view = 'medium' }) {
  const { t } = useLanguage()
  const z = stepSizes(view)
  const [mode, setMode] = useState(current?.mode ?? 'fixed')
  const [val, setVal] = useState(current ? String(current.value) : '')
  const value = parseFloat(val) || 0
  const off = mode === 'percent' ? Math.round(subtotal * Math.min(value, 100)) / 100 : Math.min(value, subtotal)
  const pick = m => { setMode(m); setVal('') }
  const half = on => `flex-1 min-h-10 text-xl rounded-full font-bold select-none transition-colors ${on ? 'bg-pink-600 text-white shadow' : 'text-gray-600 hover:bg-white/60 active:bg-white/60'}`

  const display = (
    <div className={`shrink-0 rounded-2xl border-2 border-gray-200 bg-white px-4 py-2 flex items-center justify-between gap-3 ${z.disp} font-bold`}>
      <span className="min-w-0 truncate text-base font-semibold text-gray-500">{t.wk_discount}{value > 0 ? ` −${fmt(off)}` : ''}</span>
      <span className="shrink-0">{val ? (mode === 'percent' ? `${val}%` : `$${val}`) : <span className="text-gray-300">{mode === 'percent' ? '0%' : '$0'}</span>}</span>
    </div>
  )

  // Back / No Discount / OK: fixed size, the words wrap inside the button (never spill out) at every tile size.
  const row = 'min-h-12 lg:min-h-14 px-1 text-lg leading-tight text-center rounded-2xl overflow-hidden'

  // Right column = everything that lines up with the number pad: the amount box (same width as
  // the pad), the $ / % toggle (right-aligned, one pad key wide, above the 3), the pad, and the
  // Back / No Discount / OK row (same width as the pad). The pad shrinks to the height left, so
  // nothing needs scrolling. Presets, when there are any, sit in a left column; with none, the
  // pad is centred on its own.
  const pane = (
    <div className={`flex flex-col ${z.gap} lg:h-full lg:min-h-0`}>
      {display}
      <div className="grid grid-cols-3 gap-2 shrink-0">
        <div role="group" className="col-start-3 flex rounded-full bg-gray-200 p-1">
          <button type="button" aria-pressed={mode === 'fixed'} onClick={() => pick('fixed')} className={half(mode === 'fixed')}>$</button>
          <button type="button" aria-pressed={mode === 'percent'} onClick={() => pick('percent')} className={half(mode === 'percent')}>%</button>
        </div>
      </div>
      <NumberPad view={view} fill onKey={k => setVal(v => pressKey(v, k, { maxLen: mode === 'percent' ? 5 : 8 }))} />
      <div className="grid grid-cols-3 gap-2 shrink-0">
        <button type="button" onClick={onCancel} className={`${row} border-2 border-gray-300 bg-white font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100`}>{t.wk_back}</button>
        <button type="button" onClick={() => onApply(null)} className={`${row} border-2 border-red-300 bg-white font-semibold text-red-700 hover:bg-red-50 active:bg-red-50`}>{t.wk_noDiscount}</button>
        <button type="button" disabled={!(value > 0)} onClick={() => onApply({ mode, value, reason: null })}
          className={`${row} bg-green-600 text-white font-bold disabled:opacity-40 disabled:pointer-events-none hover:bg-green-700 active:bg-green-700`}>{t.wk_ok}</button>
      </div>
    </div>
  )

  if (presets.length === 0) return <div className={`mx-auto ${z.wrap} lg:h-full lg:min-h-0`}>{pane}</div>

  return (
    <div className={`mx-auto max-w-3xl grid lg:grid-cols-2 ${z.gap} lg:h-full lg:min-h-0 lg:grid-rows-[minmax(0,1fr)]`}>
      <div className={`grid grid-cols-2 ${z.gap} content-start lg:overflow-y-auto lg:min-h-0`}>
        {presets.map(p => (
          <button key={p.id} type="button"
            className={`${z.btn} rounded-2xl border-2 border-gray-200 bg-white px-1 font-bold leading-tight text-gray-800 hover:bg-pink-50 active:bg-pink-50 overflow-hidden`}
            onClick={() => onApply({ mode: p.mode === 'percent' ? 'percent' : 'fixed', value: Number(p.value), reason: p.name })}>
            <span className="block break-words">{p.name}</span>
            <span className="block text-base font-semibold text-pink-700">{p.mode === 'percent' ? `${Number(p.value)}%` : fmt(p.value)}</span>
          </button>
        ))}
      </div>
      {pane}
    </div>
  )
}
