import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { Settings2, Check, CreditCard, Banknote } from 'lucide-react'

export default function AdminSettings() {
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    db.getSettings().then(data => {
      setSettings(data)
      setLoading(false)
    })
  }, [])

  function set(key, value) { setSettings(s => ({ ...s, [key]: value })) }

  async function handleSave(e) {
    e.preventDefault()
    await db.updateSettings(settings)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const adminLinks = [
    { to: '/admin/services', label: 'Services',    desc: 'Manage service catalog and pricing' },
    { to: '/admin/techs',    label: 'Nail Techs',  desc: 'Manage staff and commission rates' },
  ]

  if (loading || !settings) {
    return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
  }

  const surchargeLabel = {
    card_surcharge: 'Credit/Debit Surcharge',
    cash_discount:  'Cash-Only Discount',
  }[settings.surcharge_type] ?? ''

  const surchargePreview = (() => {
    if (settings.surcharge_type === 'none' || !settings.surcharge_value) return null
    const v = parseFloat(settings.surcharge_value) || 0
    const modeStr = settings.surcharge_mode === 'percent' ? `${v}%` : `$${v.toFixed(2)}`
    if (settings.surcharge_type === 'card_surcharge')
      return `Customers paying by credit or debit card will be charged an extra ${modeStr}.`
    return `Customers paying entirely in cash receive a ${modeStr} discount.`
  })()

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Admin Settings</h1>

      <div className="grid grid-cols-2 gap-3 mb-6">
        {adminLinks.map(link => (
          <Link key={link.to} to={link.to}
            className="bg-white rounded-xl border border-gray-200 p-4 hover:border-pink-300 hover:bg-pink-50 transition-colors">
            <p className="font-semibold text-gray-800">{link.label}</p>
            <p className="text-xs text-gray-500 mt-0.5">{link.desc}</p>
          </Link>
        ))}
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-5">

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
            <Settings2 size={16} /> Global Settings
          </h2>
          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Salon Name</label>
              <input
                value={settings.salon_name || ''}
                onChange={e => set('salon_name', e.target.value)}
                placeholder="e.g. Glamour Nails"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tax Rate (%)</label>
              <input
                type="number" step="0.01" min="0" max="100"
                value={settings.tax_rate != null ? parseFloat((settings.tax_rate * 100).toFixed(4)) : ''}
                onChange={e => set('tax_rate', parseFloat(e.target.value) / 100)}
                placeholder="e.g. 13"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <p className="text-xs text-gray-400 mt-1">Ontario HST = 13%</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
              <select
                value={settings.currency || 'CAD'}
                onChange={e => set('currency', e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="CAD">CAD (Canadian Dollar)</option>
                <option value="USD">USD (US Dollar)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
            <CreditCard size={16} /> Card Surcharge / Cash Discount
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Optionally add a fee for card payments or offer a discount for cash payments.
            Only one can be active at a time.
          </p>

          <div className="flex flex-col gap-2 mb-4">
            {[
              { value: 'none',            label: 'None — no surcharge or discount',        icon: null },
              { value: 'card_surcharge',  label: 'Credit/Debit card surcharge',             icon: CreditCard },
              { value: 'cash_discount',   label: 'Cash-only discount',                      icon: Banknote },
            ].map(opt => (
              <label
                key={opt.value}
                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                  settings.surcharge_type === opt.value
                    ? 'border-pink-400 bg-pink-50 text-pink-800'
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
              >
                <input
                  type="radio"
                  name="surcharge_type"
                  value={opt.value}
                  checked={settings.surcharge_type === opt.value}
                  onChange={e => set('surcharge_type', e.target.value)}
                  className="accent-pink-600"
                />
                <span className="text-sm font-medium">{opt.label}</span>
              </label>
            ))}
          </div>

          {settings.surcharge_type !== 'none' && (
            <div className="border-t border-gray-100 pt-4">
              <p className="text-sm font-medium text-gray-700 mb-3">
                {surchargeLabel} Amount
              </p>
              <div className="flex gap-3 items-center">
                <div className="flex rounded-lg overflow-hidden border border-gray-300">
                  {['percent', 'fixed'].map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => set('surcharge_mode', m)}
                      className={`px-3 py-2 text-sm font-medium transition-colors ${
                        settings.surcharge_mode === m
                          ? 'bg-pink-600 text-white'
                          : 'bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {m === 'percent' ? '%' : '$'}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={settings.surcharge_mode === 'percent' ? 100 : undefined}
                  value={settings.surcharge_value || ''}
                  onChange={e => set('surcharge_value', parseFloat(e.target.value) || 0)}
                  placeholder={settings.surcharge_mode === 'percent' ? 'e.g. 2.5' : 'e.g. 1.50'}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>

              {surchargePreview && (
                <p className="text-xs text-pink-700 bg-pink-50 rounded-lg px-3 py-2 mt-3">
                  {surchargePreview}
                </p>
              )}
            </div>
          )}
        </div>

        <button
          type="submit"
          className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700"
        >
          {saved ? <><Check size={16} /> Saved!</> : 'Save Settings'}
        </button>
      </form>
    </div>
  )
}
