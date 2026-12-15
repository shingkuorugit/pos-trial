import { useEffect, useState } from 'react'
import { CreditCard, Banknote, Tag, Plus, Trash2 } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { toast } from './Toast.jsx'
import { useDragSort, moveItem, DragHandle, OrderArrows } from './DragSort.jsx'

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

/** Payments tab: till float, tax rate, daily close flag, currency, credit card surcharge. */
export function PaymentsTab({ draft, set }) {
  const { t } = useLanguage()
  const mode = draft.credit_surcharge_mode
  const fieldNum = (key, props = {}) => (
    <input type="number" value={draft[key]} onChange={e => set(key, e.target.value)} onFocus={e => e.target.select()} className={`w-40 ${INPUT}`} {...props} />
  )
  return (
    <>
      <section className={CARD}>
        <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2"><CreditCard size={16} /> {t.ad_paymentsCard}</h2>
        <div className="flex flex-col gap-4">
          <Row label={t.settings_tillFloat} hint={t.ad_tillHint}>{fieldNum('till_float', { step: 1, min: 0, placeholder: fill(t.ad_eg, { x: 150 }) })}</Row>
          <Row label={t.settings_taxRate} hint={t.ad_taxHint}>{fieldNum('tax_pct', { step: 0.01, min: 0, max: 100, placeholder: fill(t.ad_eg, { x: 13 }) })}</Row>
          <Row label={t.settings_varianceFlag} hint={t.settings_varianceFlagHint}>{fieldNum('close_variance_flag', { step: 1, min: 0 })}</Row>
          <Row label={t.settings_currency}>
            <select value={draft.currency} onChange={e => set('currency', e.target.value)} className={`w-40 ${INPUT}`}>
              <option value="CAD">{t.ad_cad}</option>
              <option value="USD">{t.ad_usd}</option>
            </select>
          </Row>
        </div>
      </section>

      <section className={CARD}>
        <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2"><CreditCard size={16} /> {t.settings_creditSurcharge}</h2>
        <p className="text-xs text-gray-500 mb-4">{t.ad_surchargeD}</p>
        <div className="flex flex-col gap-4">
          <Row label={t.ad_surchargeType}>
            <div className="flex rounded-lg overflow-hidden border border-gray-300 w-fit">
              {[['percent', '%'], ['fixed', '$']].map(([m, label]) => (
                <button key={m} type="button" onClick={() => set('credit_surcharge_mode', m)}
                  className={`px-4 py-2 text-sm font-medium transition-colors ${mode === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{label}</button>
              ))}
            </div>
          </Row>
          <Row label={t.ad_surchargeAmt} hint={mode === 'percent' ? t.ad_surchargePctH : t.ad_surchargeFixH}>
            {fieldNum('credit_surcharge_value', { step: 0.01, min: 0, max: mode === 'percent' ? 100 : undefined, placeholder: t.ad_zeroOff })}
          </Row>
          {parseFloat(draft.credit_surcharge_value) > 0 && (
            <p className="text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-2">
              {mode === 'percent' ? fill(t.ad_surchargePctN, { x: draft.credit_surcharge_value }) : fill(t.ad_surchargeFixN, { x: parseFloat(draft.credit_surcharge_value).toFixed(2) })}
            </p>
          )}
        </div>
      </section>
    </>
  )
}

/** Discounts tab, first card: % off when the customer pays cash (saved with the page's Save bar). */
export function CashDiscountCard({ draft, set }) {
  const { t } = useLanguage()
  return (
    <section className={CARD}>
      <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2"><Banknote size={16} /> {t.settings_cashDiscount}</h2>
      <p className="text-xs text-gray-500 mb-4">{t.ad_cashDiscD}</p>
      <Row label={t.ad_cashDiscLbl} hint={t.ad_cashDiscHint}>
        <input type="number" step="0.1" min="0" max="100" value={draft.cash_discount_pct} onChange={e => set('cash_discount_pct', e.target.value)}
          onFocus={e => e.target.select()} placeholder={t.ad_zeroOff} className={`w-40 ${INPUT}`} />
      </Row>
      {parseFloat(draft.cash_discount_pct) > 0 && <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-4">{fill(t.ad_cashDiscN, { x: draft.cash_discount_pct })}</p>}
    </section>
  )
}

/** Commission rule: does a discount lower what the tech is paid? Same setting wherever it is shown. */
export function CommissionBasisCard({ value, onChange }) {
  const { t } = useLanguage()
  const opts = [['before', t.cb_before, t.cb_beforeD], ['after', t.cb_after, t.cb_afterD]]
  return (
    <section className={CARD}>
      <h2 className="font-semibold text-gray-800 mb-1">{t.cb_title}</h2>
      <p className="text-xs text-gray-500 mb-3">{t.cb_intro}</p>
      <div className="space-y-2">
        {opts.map(([v, label, desc]) => (
          <label key={v} className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${value === v ? 'border-pink-500 bg-pink-50' : 'border-gray-200'}`}>
            <input type="radio" name="commission_basis" checked={value === v} onChange={() => onChange(v)} className="mt-1 accent-pink-600" />
            <span><span className="block text-sm font-medium text-gray-800">{label}</span><span className="block text-xs text-gray-500">{desc}</span></span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-400 mt-3">{t.cb_note}</p>
    </section>
  )
}

/** Same card, saves the moment it is changed (Nail techs page). */
export function CommissionBasisInstant() {
  const [value, setValue] = useState(null)
  useEffect(() => { db.getSettings().then(s => setValue(s.commission_basis === 'after' ? 'after' : 'before')) }, [])
  if (value === null) return null
  const change = async v => {
    const old = value; setValue(v)
    try { await db.updateSettings({ commission_basis: v }); toast('✓', 'ok') } catch (e) { setValue(old); toast(e.message, 'error') }
  }
  return <CommissionBasisCard value={value} onChange={change} />
}

/** Discount buttons shown on the slip form / checkout: add, delete and drag to reorder (all save at once). */
export function DiscountPresetsCard() {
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
