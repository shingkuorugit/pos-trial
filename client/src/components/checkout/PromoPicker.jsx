import { X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { promoDiscount, promoLabel } from '../../utils/promo.mjs'
import { fmt } from '../../utils/calculations.js'

/** Front desk: pick one of the client's online promos (only ones the owner allowed at the desk) and apply it to this sale. */
export default function PromoPicker({ promos, cart, services, onPick, onClose }) {
  const { t } = useLanguage()
  const lines = cart.lines.map(l => ({ category: services.find(s => s.id === l.serviceId)?.category, price: l.price }))
  const rows = promos.map(p => {
    const promo = { discountType: p.discount_type, discountValue: Number(p.discount_value), categories: p.categories ?? [] }
    return { p, promo, amount: promoDiscount(promo, lines) }
  })
  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold text-gray-900">{t.wk_promoTitle}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-xl hover:bg-gray-100"><X size={24} /></button>
        </div>
        <div className="space-y-3">
          {rows.map(({ p, promo, amount }) => (
            <div key={p.code_id} className="rounded-2xl border-2 border-gray-200 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-lg font-semibold text-gray-900">{p.name}</p>
                <p className="text-base text-gray-500">{promoLabel(promo)}</p>
                {amount <= 0 && <p className="text-sm text-amber-700">{t.wk_promoNone}</p>}
              </div>
              <button type="button" disabled={amount <= 0}
                onClick={() => onPick({ name: p.name, amount, stack: p.allow_loyalty_stack === true, codeId: p.code_id })}
                className="shrink-0 rounded-2xl bg-pink-600 text-white px-5 py-3 text-lg font-semibold disabled:opacity-40">
                {t.wk_promoApply} {amount > 0 ? `−${fmt(amount)}` : ''}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
