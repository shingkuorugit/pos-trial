import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { Settings2, Check, CreditCard, Banknote } from 'lucide-react'

function SettingRow({ label, hint, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      {hint && <p className="text-xs text-gray-400 mb-2">{hint}</p>}
      {children}
    </div>
  )
}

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

        <h2 className="text-lg font-bold text-gray-800 mt-2">Other</h2>

        {/* ── Credit Card Surcharge ── */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
            <CreditCard size={16} /> Credit Card Surcharge
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Added to the bill when the customer pays by credit card. Does not apply to debit. Set to 0 to disable.
          </p>
          <div className="flex flex-col gap-4">
            <SettingRow label="Surcharge Type">
              <div className="flex rounded-lg overflow-hidden border border-gray-300 w-fit">
                {[['percent', '%'], ['fixed', '$']].map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => set('credit_surcharge_mode', m)}
                    className={`px-4 py-2 text-sm font-medium transition-colors ${
                      (settings.credit_surcharge_mode ?? 'percent') === m
                        ? 'bg-pink-600 text-white'
                        : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </SettingRow>
            <SettingRow
              label="Surcharge Amount"
              hint={(settings.credit_surcharge_mode ?? 'percent') === 'percent'
                ? 'Enter a percentage, e.g. 2.5 for 2.5%'
                : 'Enter a flat dollar amount, e.g. 1.50'}
            >
              <input
                type="number"
                step="0.01"
                min="0"
                max={(settings.credit_surcharge_mode ?? 'percent') === 'percent' ? 100 : undefined}
                value={settings.credit_surcharge_value ?? ''}
                onChange={e => set('credit_surcharge_value', parseFloat(e.target.value) || 0)}
                placeholder="0 = disabled"
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            {parseFloat(settings.credit_surcharge_value) > 0 && (
              <p className="text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-2">
                {(settings.credit_surcharge_mode ?? 'percent') === 'percent'
                  ? `Credit card payments will be charged an extra ${settings.credit_surcharge_value}%.`
                  : `Credit card payments will be charged an extra $${parseFloat(settings.credit_surcharge_value).toFixed(2)}.`}
              </p>
            )}
          </div>
        </div>

        {/* ── Cash Discount ── */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
            <Banknote size={16} /> Cash Discount
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Percentage discount applied when the entire bill is paid in cash (no card, debit, or gift card). Set to 0 to disable.
          </p>
          <SettingRow label="Discount (%)" hint="e.g. 10 for 10% off — applied to the service total">
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={settings.cash_discount_pct ?? ''}
              onChange={e => set('cash_discount_pct', parseFloat(e.target.value) || 0)}
              placeholder="0 = disabled"
              className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </SettingRow>
          {parseFloat(settings.cash_discount_pct) > 0 && (
            <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-4">
              Customers paying 100% in cash receive a {settings.cash_discount_pct}% discount.
            </p>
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
