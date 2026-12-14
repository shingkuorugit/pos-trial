import { useEffect, useState } from 'react'
import { CreditCard, Banknote, Tag, Plus, Trash2 } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { toast } from './Toast.jsx'
import { useDragSort, moveItem, DragHandle, OrderArrows } from './DragSort.jsx'
import PaymentsCard from './PaymentsCard.jsx'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'
const EMPTY_PRESET = { name: '', mode: 'percent', value: '' }
const CARD = 'bg-white rounded-xl border border-gray-200 p-5'

function Row({ label, hint, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      {hint && <p className="text-xs text-gray-400 mb-2">{hint}</p>}
      {children}
    </div>
  )
}

/** Credit card surcharge: type (% or $) saves when tapped, the amount when you leave the box. */
function SurchargeCard({ settings, onSaved }) {
  const { t } = useLanguage()
  const [value, setValue] = useState(String(settings.credit_surcharge_value ?? ''))
  const mode = settings.credit_surcharge_mode ?? 'percent'
  async function save(patch) {
    try { await db.updateSettings(patch); onSaved(patch); toast(t.sb_saved) } catch (e) { toast(e.message || t.ad_saveFailed, 'error') }
  }
  return (
    <section className={CARD}>
      <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2"><CreditCard size={16} /> {t.settings_creditSurcharge}</h2>
      <p className="text-xs text-gray-500 mb-4">{t.ad_surchargeD}</p>
      <div className="flex flex-col gap-4">
        <Row label={t.ad_surchargeType}>
          <div className="flex rounded-lg overflow-hidden border border-gray-300 w-fit">
            {[['percent', '%'], ['fixed', '$']].map(([m, label]) => (
              <button key={m} type="button" onClick={() => { if (m !== mode) save({ credit_surcharge_mode: m }) }}
                className={`px-4 py-2 text-sm font-medium transition-colors ${mode === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}</button>
            ))}
          </div>
        </Row>
        <Row label={t.ad_surchargeAmt} hint={mode === 'percent' ? t.ad_surchargePctH : t.ad_surchargeFixH}>
          <input type="number" step="0.01" min="0" max={mode === 'percent' ? 100 : undefined} value={value}
            onChange={e => setValue(e.target.value)} onFocus={e => e.target.select()}
            onBlur={() => { const v = parseFloat(value) || 0; setValue(String(v)); if (v !== (parseFloat(settings.credit_surcharge_value) || 0)) save({ credit_surcharge_value: v }) }}
            placeholder={t.ad_zeroOff} className={`w-40 ${INPUT}`} />
        </Row>
        {parseFloat(value) > 0 && (
          <p className="text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-2">
            {mode === 'percent' ? fill(t.ad_surchargePctN, { x: value }) : fill(t.ad_surchargeFixN, { x: parseFloat(value).toFixed(2) })}
          </p>
        )}
      </div>
    </section>
  )
}

/** Cash discount (% off when paying cash). */
function CashDiscountCard({ settings, onSaved }) {
  const { t } = useLanguage()
  const [value, setValue] = useState(String(settings.cash_discount_pct ?? ''))
  async function save(patch) {
    try { await db.updateSettings(patch); onSaved(patch); toast(t.sb_saved) } catch (e) { toast(e.message || t.ad_saveFailed, 'error') }
  }
  return (
    <section className={CARD}>
      <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2"><Banknote size={16} /> {t.settings_cashDiscount}</h2>
      <p className="text-xs text-gray-500 mb-4">{t.ad_cashDiscD}</p>
      <Row label={t.ad_cashDiscLbl} hint={t.ad_cashDiscHint}>
        <input type="number" step="0.1" min="0" max="100" value={value} onChange={e => setValue(e.target.value)} onFocus={e => e.target.select()}
          onBlur={() => { const v = parseFloat(value) || 0; setValue(String(v)); if (v !== (parseFloat(settings.cash_discount_pct) || 0)) save({ cash_discount_pct: v }) }}
          placeholder={t.ad_zeroOff} className={`w-40 ${INPUT}`} />
      </Row>
      {parseFloat(value) > 0 && <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-4">{fill(t.ad_cashDiscN, { x: value })}</p>}
    </section>
  )
}

/** Discount buttons shown on the slip form / checkout: add, delete and drag to reorder (all save at once). */
function DiscountPresetsCard() {
  const { t } = useLanguage()
  const [presets, setPresets] = useState([])
  const [newPreset, setNewPreset] = useState(EMPTY_PRESET)
  const [error, setError] = useState('')
  useEffect(() => { db.getDiscountPresets().then(setPresets) }, [])

  const sort = useDragSort(presets.length, async (from, to) => {
    const next = moveItem(presets, from, to).map((p, i) => ({ ...p, sort_order: i }))
    const changed = next.filter(p => p.sort_order !== presets.find(x => x.id === p.id)?.sort_order)
    setPresets(next)
    try {
      for (const p of changed) await db.updateDiscountPreset(p.id, { sort_order: p.sort_order })
      toast(t.toast_orderSaved)
    } catch (err) { toast(err.message || t.ad_saveFailed, 'error') }
  })

  async function add(e) {
    e.preventDefault()
    if (!newPreset.name.trim()) { setError(t.ad_nameReq); return }
    if (!newPreset.value || parseFloat(newPreset.value) <= 0) { setError(t.ad_valueReq); return }
    setError('')
    const saved = await db.addDiscountPreset({ name: newPreset.name.trim(), mode: newPreset.mode, value: parseFloat(newPreset.value), sort_order: presets.length })
    if (!saved) { setError(t.ad_saveFailed); return }
    setPresets(prev => [...prev, saved]); setNewPreset(EMPTY_PRESET); toast(t.sb_saved)
  }
  async function remove(id) {
    await db.deleteDiscountPreset(id)
    setPresets(prev => prev.filter(p => p.id !== id)); toast(t.toast_deleted)
  }

  return (
    <section className={CARD}>
      <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2"><Tag size={16} /> {t.ad_presets}</h2>
      <p className="text-xs text-gray-500 mb-4">{t.ad_presetsD}</p>
      {presets.length > 0 && (
        <div className="flex flex-col gap-2 mb-4">
          {presets.map((p, pi) => (
            <div key={p.id} {...sort.rowProps(pi)} className={`flex items-center justify-between pl-1 pr-3 py-2 bg-gray-50 rounded-lg text-sm ${sort.rowClass(pi)}`}>
              <span className="flex items-center gap-1 min-w-0">
                {presets.length > 1 && <><DragHandle {...sort.handleProps(pi)} title={t.sv_drag} /><OrderArrows onUp={sort.up(pi)} onDown={sort.down(pi)} /></>}
                <span className="font-medium text-gray-800 truncate">{p.name}</span>
              </span>
              <div className="flex items-center gap-3">
                <span className="text-gray-500">{fill(t.ad_presetOff, { x: p.mode === 'percent' ? `${parseFloat(p.value)}%` : `${parseFloat(p.value).toFixed(2)}` })}</span>
                <button type="button" onClick={() => remove(p.id)} className="text-gray-400 hover:text-red-500"><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={add} className="flex flex-col gap-2">
        <div className="flex gap-2">
          <input type="text" placeholder={t.ad_presetName} value={newPreset.name} onChange={e => setNewPreset(p => ({ ...p, name: e.target.value }))} className={`flex-1 ${INPUT}`} />
          <div className="flex rounded-lg overflow-hidden border border-gray-300 shrink-0">
            {[['percent', '%'], ['fixed', '$']].map(([m, label]) => (
              <button key={m} type="button" onClick={() => setNewPreset(p => ({ ...p, mode: m }))}
                className={`px-3 py-2 text-sm font-medium transition-colors ${newPreset.mode === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}</button>
            ))}
          </div>
          <input type="number" step="0.01" min="0" max={newPreset.mode === 'percent' ? 100 : undefined}
            placeholder={newPreset.mode === 'percent' ? fill(t.ad_eg, { x: 10 }) : '0.00'} value={newPreset.value}
            onChange={e => setNewPreset(p => ({ ...p, value: e.target.value }))} className={`w-24 ${INPUT}`} />
          <button type="submit" className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 shrink-0"><Plus size={15} /> {t.ad_add}</button>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </form>
    </section>
  )
}

/** Everything about taking money, in one stack: Payments, credit card surcharge, cash discount, discount presets. */
export default function MoneyCards({ settings, onSaved }) {
  return (
    <>
      <PaymentsCard settings={settings} onSaved={onSaved} />
      <SurchargeCard settings={settings} onSaved={onSaved} />
      <CashDiscountCard settings={settings} onSaved={onSaved} />
      <DiscountPresetsCard />
    </>
  )
}
