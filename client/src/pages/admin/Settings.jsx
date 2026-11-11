import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { Settings2, Check, CreditCard, Banknote, Tag, Plus, Trash2, Gift } from 'lucide-react'

function SettingRow({ label, hint, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      {hint && <p className="text-xs text-gray-400 mb-2">{hint}</p>}
      {children}
    </div>
  )
}

const EMPTY_PRESET = { name: '', mode: 'percent', value: '' }

export default function AdminSettings() {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saved, setSaved]       = useState(false)
  const [saveError, setSaveError] = useState('')

  const [presets, setPresets]       = useState([])
  const [newPreset, setNewPreset]   = useState(EMPTY_PRESET)
  const [presetError, setPresetError] = useState('')

  useEffect(() => {
    Promise.all([db.getSettings(), db.getDiscountPresets()]).then(([data, ps]) => {
      setSettings(data)
      setPresets(ps)
      setLoading(false)
    })
  }, [])

  async function handleAddPreset(e) {
    e.preventDefault()
    if (!newPreset.name.trim()) { setPresetError('Name is required'); return }
    if (!newPreset.value || parseFloat(newPreset.value) <= 0) { setPresetError('Value must be greater than 0'); return }
    setPresetError('')
    const saved = await db.addDiscountPreset({
      name:  newPreset.name.trim(),
      mode:  newPreset.mode,
      value: parseFloat(newPreset.value),
      sort_order: presets.length,
    })
    if (!saved) { setPresetError('Failed to save — please try again'); return }
    setPresets(prev => [...prev, saved])
    setNewPreset(EMPTY_PRESET)
  }

  async function handleDeletePreset(id) {
    await db.deleteDiscountPreset(id)
    setPresets(prev => prev.filter(p => p.id !== id))
  }

  function set(key, value) { setSettings(s => ({ ...s, [key]: value })) }

  async function handleSave(e) {
    e.preventDefault()
    setSaveError('')
    try {
      await db.updateSettings(settings)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      setSaveError(err.message || 'Failed to save — please try again')
    }
  }

  const adminLinks = [
    { to: '/admin/services', label: 'Services',    desc: 'Manage service catalog and pricing' },
    { to: '/admin/techs',    label: 'Nail Techs',  desc: 'Staff, commission, services they do' },
    { to: '/admin/shifts',   label: 'Shifts',      desc: 'Who works when, day changes' },
    { to: '/admin/appointments', label: 'Appointment Settings', desc: 'Booking rules, service lengths, closed dates' },
  ]

  if (loading || !settings) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{t.settings_title}</h1>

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
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_salonName}</label>
              <input
                value={settings.salon_name || ''}
                onChange={e => set('salon_name', e.target.value)}
                placeholder="e.g. Glamour Nails"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_taxRate}</label>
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
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_tillFloat}</label>
              <input
                type="number" step="1" min="0"
                value={settings.till_float ?? 150}
                onChange={e => set('till_float', parseFloat(e.target.value) || 0)}
                placeholder="e.g. 150"
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <p className="text-xs text-gray-400 mt-1">Amount to return to the cash till before closing</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_currency}</label>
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
            <CreditCard size={16} /> {t.settings_creditSurcharge}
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
            <Banknote size={16} /> {t.settings_cashDiscount}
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

        {/* ── Loyalty Program ── */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
            <Gift size={16} /> {t.settings_loyalty}
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            Clients automatically earn credits based on pre-tax service spending. Each credit can be redeemed for a dollar discount. Set spend threshold to 0 to disable.
          </p>
          <div className="flex flex-col gap-4">
            <SettingRow label={t.settings_spendThreshold} hint={t.settings_spendHint}>
              <input
                type="number" step="1" min="0"
                value={settings.loyalty_spend_threshold ?? ''}
                onChange={e => set('loyalty_spend_threshold', parseFloat(e.target.value) || 0)}
                placeholder="0 = disabled"
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            <SettingRow label={t.settings_creditValue} hint={t.settings_creditHint}>
              <input
                type="number" step="0.01" min="0"
                value={settings.loyalty_credit_value ?? ''}
                onChange={e => set('loyalty_credit_value', parseFloat(e.target.value) || 0)}
                placeholder="e.g. 10.00"
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            {parseFloat(settings.loyalty_spend_threshold) > 0 && parseFloat(settings.loyalty_credit_value) > 0 && (
              <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2">
                Every ${parseFloat(settings.loyalty_spend_threshold).toFixed(0)} spent earns 1 credit worth ${parseFloat(settings.loyalty_credit_value).toFixed(2)} off.
              </p>
            )}
          </div>
        </div>

        <button
          type="submit"
          className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700"
        >
          {saved ? <><Check size={16} /> {t.settings_saved}</> : t.settings_save}
        </button>
        {saveError && (
          <p className="text-sm text-red-600 text-center">{saveError}</p>
        )}
      </form>

      {/* ── Discount Presets ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5">
        <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
          <Tag size={16} /> Discount Presets
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          Saved discounts that appear as a quick-select dropdown on the slip form.
        </p>

        {/* Existing presets */}
        {presets.length > 0 && (
          <div className="flex flex-col gap-2 mb-4">
            {presets.map(p => (
              <div key={p.id} className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg text-sm">
                <span className="font-medium text-gray-800">{p.name}</span>
                <div className="flex items-center gap-3">
                  <span className="text-gray-500">
                    {p.mode === 'percent' ? `${parseFloat(p.value)}%` : `$${parseFloat(p.value).toFixed(2)}`} off
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(p.id)}
                    className="text-gray-400 hover:text-red-500"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add new preset */}
        <form onSubmit={handleAddPreset} className="flex flex-col gap-2">
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Name (e.g. Student Discount)"
              value={newPreset.name}
              onChange={e => setNewPreset(p => ({ ...p, name: e.target.value }))}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <div className="flex rounded-lg overflow-hidden border border-gray-300 shrink-0">
              {[['percent', '%'], ['fixed', '$']].map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setNewPreset(p => ({ ...p, mode: m }))}
                  className={`px-3 py-2 text-sm font-medium transition-colors ${
                    newPreset.mode === m ? 'bg-pink-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="number" step="0.01" min="0"
              max={newPreset.mode === 'percent' ? 100 : undefined}
              placeholder={newPreset.mode === 'percent' ? 'e.g. 10' : '0.00'}
              value={newPreset.value}
              onChange={e => setNewPreset(p => ({ ...p, value: e.target.value }))}
              className="w-24 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <button
              type="submit"
              className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 shrink-0"
            >
              <Plus size={15} /> Add
            </button>
          </div>
          {presetError && <p className="text-xs text-red-600">{presetError}</p>}
        </form>
      </div>
    </div>
  )
}
