import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { Settings2, Check, CreditCard, Banknote, Tag, Plus, Trash2, Gift, RotateCcw, Lock } from 'lucide-react'
import { supabase } from '../../lib/supabase.js'
import { useAuth } from '../../context/AuthContext'
import { isLoyaltyOn, notifyLoyaltyChanged } from '../../hooks/useLoyalty.js'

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

  // Loyalty on/off saves right away (not with the Save button).
  const loyaltyOn = isLoyaltyOn(settings)
  const [switching, setSwitching]     = useState(false)
  const [switchError, setSwitchError] = useState('')
  const [resetOpen, setResetOpen]     = useState(false)

  async function toggleLoyalty() {
    const next = loyaltyOn ? 'false' : 'true'
    setSwitching(true)
    setSwitchError('')
    try {
      await db.updateSettings({ loyalty_enabled: next })
      set('loyalty_enabled', next)
      notifyLoyaltyChanged()
    } catch (err) {
      setSwitchError(err.message || 'Could not change the setting — try again.')
    } finally {
      setSwitching(false)
    }
  }

  async function handleSave(e) {
    e.preventDefault()
    setSaveError('')
    try {
      await db.updateSettings(settings)
      notifyLoyaltyChanged()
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
    { to: '/activity',       label: 'Staff Activity', desc: 'Cancellations, deletes, voids and other flagged actions' },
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
          <div className="flex items-start justify-between gap-3 mb-1">
            <h2 className="font-semibold text-gray-800 flex items-center gap-2">
              <Gift size={16} /> {t.settings_loyalty}
            </h2>
            <LoyaltySwitch on={loyaltyOn} busy={switching} onChange={toggleLoyalty} />
          </div>
          <p className="text-xs text-gray-500 mb-4">
            {loyaltyOn
              ? 'On — clients earn credits on pre-tax service spending and can redeem them for a dollar discount.'
              : 'Off — no credits are earned or redeemed, and the Loyalty tab is hidden. Turn it on for slow periods (e.g. winter). Credits clients already have are kept until you reset them.'}
          </p>
          {switchError && <p className="text-xs text-red-600 mb-3">{switchError}</p>}
          <div className={`flex flex-col gap-4 ${loyaltyOn ? '' : 'opacity-60'}`}>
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
          <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">Start fresh: set every client's credits back to 0.</p>
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 text-sm font-medium hover:bg-red-50"
            >
              <RotateCcw size={14} /> Reset all credits
            </button>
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

      {resetOpen && <ResetCreditsModal onClose={() => setResetOpen(false)} />}
    </div>
  )
}

function LoyaltySwitch({ on, busy, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={onChange}
      className="shrink-0 inline-flex items-center gap-2 text-sm font-medium disabled:opacity-50"
    >
      <span className={on ? 'text-green-700' : 'text-gray-500'}>{on ? 'On' : 'Off'}</span>
      <span className={`relative w-11 h-6 rounded-full transition-colors ${on ? 'bg-green-500' : 'bg-gray-300'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

// Asks for the owner's password again (even inside the admin area) before
// wiping every client's credits.
function ResetCreditsModal({ onClose }) {
  const { user } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy]   = useState(false)
  const [error, setError] = useState('')
  const [done, setDone]   = useState(null)

  async function handleReset(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({ email: user.email, password })
      if (authErr) { setError('Incorrect password.'); return }
      setDone(await db.resetAllLoyaltyCredits())
    } catch (err) {
      setError(err.message || 'Reset failed — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className="text-lg font-bold text-gray-900 mb-2">Credits reset</h2>
            <p className="text-sm text-gray-600 mb-5">
              {done.clients > 0
                ? `Cleared credits for ${done.clients} client${done.clients !== 1 ? 's' : ''}. Everyone is at 0.`
                : 'No client had credits — nothing to clear.'}
            </p>
            <button onClick={onClose} className="w-full bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700">Done</button>
          </>
        ) : (
          <form onSubmit={handleReset} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center"><Lock size={16} className="text-red-600" /></div>
              <h2 className="text-lg font-bold text-gray-900">Reset all credits?</h2>
            </div>
            <p className="text-sm text-gray-600">
              Every client's loyalty credits go back to 0. This can't be undone. Past slips and their discounts are not changed.
            </p>
            <label className="text-sm text-gray-700">
              Type <span className="font-semibold">RESET</span> to confirm
              <input
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
              />
            </label>
            <label className="text-sm text-gray-700">
              Admin password
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
              />
            </label>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex gap-2 mt-1">
              <button type="button" onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
              <button
                type="submit"
                disabled={busy || !password || confirmText.trim().toUpperCase() !== 'RESET'}
                className="flex-1 bg-red-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? 'Resetting…' : 'Reset credits'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
