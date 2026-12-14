import { useState } from 'react'
import { CreditCard } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { toast } from './Toast.jsx'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'

/**
 * Till float, tax rate, daily close flag and currency. Each box saves by itself when you leave it (a toast confirms), so it works
 * on Admin → Checkout and on Salon & payments (when the walk-in checkout is off). onSaved(patch) lets the page refresh its copy.
 */
export default function PaymentsCard({ settings, onSaved }) {
  const { t } = useLanguage()
  const [till, setTill] = useState(String(settings.till_float ?? 150))
  const [tax, setTax] = useState(settings.tax_rate != null ? String(parseFloat((settings.tax_rate * 100).toFixed(4))) : '')
  const [flag, setFlag] = useState(String(settings.close_variance_flag ?? 10))

  async function save(patch) {
    try { await db.updateSettings(patch); onSaved?.(patch); toast(t.sb_saved) } catch (e) { toast(e.message || t.ad_saveFailed, 'error') }
  }
  const num = v => parseFloat(v) || 0

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2"><CreditCard size={16} /> {t.ad_paymentsCard}</h2>
      <div className="flex flex-col gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_tillFloat}</label>
          <input type="number" step="1" min="0" value={till} onChange={e => setTill(e.target.value)} onFocus={e => e.target.select()}
            onBlur={() => { const v = num(till); setTill(String(v)); if (v !== num(settings.till_float ?? 150)) save({ till_float: v }) }}
            placeholder={fill(t.ad_eg, { x: 150 })} className={`w-40 ${INPUT}`} />
          <p className="text-xs text-gray-400 mt-1">{t.ad_tillHint}</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_taxRate}</label>
          <input type="number" step="0.01" min="0" max="100" value={tax} onChange={e => setTax(e.target.value)}
            onBlur={() => { const v = num(tax) / 100; if (tax !== '' && Math.abs(v - (settings.tax_rate ?? 0)) > 1e-9) save({ tax_rate: v }) }}
            placeholder={fill(t.ad_eg, { x: 13 })} className={`w-40 ${INPUT}`} />
          <p className="text-xs text-gray-400 mt-1">{t.ad_taxHint}</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_varianceFlag}</label>
          <input type="number" step="1" min="0" value={flag} onChange={e => setFlag(e.target.value)} onFocus={e => e.target.select()}
            onBlur={() => { const v = num(flag); setFlag(String(v)); if (v !== num(settings.close_variance_flag ?? 10)) save({ close_variance_flag: v }) }}
            className={`w-40 ${INPUT}`} />
          <p className="text-xs text-gray-400 mt-1">{t.settings_varianceFlagHint}</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_currency}</label>
          <select value={settings.currency || 'CAD'} onChange={e => save({ currency: e.target.value })} className={`w-40 ${INPUT}`}>
            <option value="CAD">{t.ad_cad}</option>
            <option value="USD">{t.ad_usd}</option>
          </select>
        </div>
      </div>
    </section>
  )
}
