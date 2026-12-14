import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import { Settings2, CreditCard, Banknote, Tag, Plus, Trash2, Gift, RotateCcw, Lock, Mail, MapPin, Phone, Image as ImageIcon, Globe, Loader2 } from 'lucide-react'
import PhoneField from '../../components/PhoneField.jsx'
import { supabase } from '../../lib/supabase.js'
import { useAuth } from '../../context/AuthContext'
import { isLoyaltyOn, notifyLoyaltyChanged } from '../../hooks/useLoyalty.js'
import { fill } from '../../utils/adminTranslations.js'
import ResetRequestBanner from '../../components/ResetRequestBanner.jsx'
import TrialReset from '../../components/TrialReset.jsx' // TRIAL REPO ONLY
import { parseNotifyEmails, isValidEmail } from '../../utils/notifyEmails.mjs'
import RichTextEditor from '../../components/RichTextEditor.jsx'
import Switch from '../../components/Switch.jsx'
import { EMAIL_TYPES, parseEmailPrefs } from '../../utils/emailPrefs.mjs'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import { toast } from '../../components/Toast.jsx'
import { useDragSort, moveItem, DragHandle, OrderArrows } from '../../components/DragSort.jsx'
import SetupChecklist from '../../components/SetupChecklist.jsx'
import WalkinSwitch from '../../components/WalkinSwitch.jsx'
import { CORE_VERSION, BUILD_SHA, BUILD_TIME } from '../../version.js'
import UpdateCheck from '../../components/UpdateCheck.jsx'
import { emailCase } from '../../utils/textCase.mjs'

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

/** The "Set up email details" fields, from saved settings. */
function emailSetupFrom(s) {
  return {
    address: s?.salon_address ?? '',
    mapsUrl: s?.salon_maps_url ?? '',
    phone: s?.salon_phone ?? '',
    extra: s?.client_email_extra ?? '',
    websiteUrl: s?.salon_website_url ?? '',
    websiteLabel: s?.salon_website_label ?? '',
  }
}

/**
 * One component, three Settings pages (sidebar → Settings):
 *   section 'salon'   → Salon & payments (/admin/settings)
 *   section 'emails'  → Emails (/admin/emails)
 *   section 'loyalty' → Loyalty (/admin/loyalty)
 * They share loading and the floating Save bar; each page only shows its own cards.
 */
// Settings typed into number boxes: held as text while typing, so clearing the box doesn't snap back to 0
const NUMBER_KEYS = ['till_float', 'close_variance_flag', 'credit_surcharge_value', 'cash_discount_pct']

export default function AdminSettings({ section = 'salon' }) {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  // Last-saved values: the Save bar compares against these. Things that save
  // instantly (switches, logo, notify list) update both via commit().
  const [baseline, setBaseline] = useState(null)
  const [saveState, runSave] = useSaveStatus()
  const [emailSetup, setEmailSetup] = useState(() => emailSetupFrom({})) // "Set up email details" fields

  const [presets, setPresets]       = useState([])
  const [newPreset, setNewPreset]   = useState(EMPTY_PRESET)
  const [presetError, setPresetError] = useState('')

  useEffect(() => {
    Promise.all([db.getSettings(), db.getDiscountPresets()]).then(([data, ps]) => {
      setSettings(data)
      setBaseline(data)
      setEmailSetup(emailSetupFrom(data))
      setPresets(ps)
      setLoading(false)
    })
  }, [])

  async function handleAddPreset(e) {
    e.preventDefault()
    if (!newPreset.name.trim()) { setPresetError(t.ad_nameReq); return }
    if (!newPreset.value || parseFloat(newPreset.value) <= 0) { setPresetError(t.ad_valueReq); return }
    setPresetError('')
    const saved = await db.addDiscountPreset({
      name:  newPreset.name.trim(),
      mode:  newPreset.mode,
      value: parseFloat(newPreset.value),
      sort_order: presets.length,
    })
    if (!saved) { setPresetError(t.ad_saveFailed); return }
    setPresets(prev => [...prev, saved])
    setNewPreset(EMPTY_PRESET)
    toast(t.sb_saved)
  }

  // Order of the discount buttons on the slip form — drag or arrows, saved straight away.
  const presetSort = useDragSort(presets.length, async (from, to) => {
    const next = moveItem(presets, from, to).map((p, i) => ({ ...p, sort_order: i }))
    const changed = next.filter(p => p.sort_order !== presets.find(x => x.id === p.id)?.sort_order)
    setPresets(next)
    try {
      for (const p of changed) await db.updateDiscountPreset(p.id, { sort_order: p.sort_order })
      toast(t.toast_orderSaved)
    } catch (err) { toast(err.message || t.ad_saveFailed, 'error') }
  })

  async function handleDeletePreset(id) {
    await db.deleteDiscountPreset(id)
    setPresets(prev => prev.filter(p => p.id !== id))
    toast(t.toast_deleted)
  }

  function set(key, value) { setSettings(s => ({ ...s, [key]: value })) }
  /** Value already saved to the DB: update the form and the saved baseline. */
  function commit(key, value, quiet = false) {
    set(key, value); setBaseline(b => ({ ...b, [key]: value }))
    if (!quiet) toast(t.sb_saved)
  }

  // Notification emails — a JSON array string in settings.notify_emails, saved
  // with the rest of the form (same batched Save button).
  const [newNotifyEmail, setNewNotifyEmail] = useState('')
  const [notifyError, setNotifyError] = useState('')
  const notifyEmails = parseNotifyEmails(settings?.notify_emails)

  // Saved immediately (like toggleLoyalty) rather than batched with the main
  // Save button, so this row can have its own form/Enter-key without
  // submitting the big settings form around it.
  async function handleAddNotifyEmail(e) {
    e.preventDefault()
    const email = newNotifyEmail.trim().toLowerCase()
    if (!isValidEmail(email)) { setNotifyError(t.ad_notifyInvalid); return }
    if (notifyEmails.includes(email)) { setNotifyError(t.ad_notifyDup); return }
    setNotifyError('')
    const next = JSON.stringify([...notifyEmails, email])
    try {
      await db.updateSettings({ notify_emails: next })
      commit('notify_emails', next)
      setNewNotifyEmail('')
    } catch (err) {
      setNotifyError(err.message || t.ad_saveFailed)
    }
  }

  async function handleRemoveNotifyEmail(email) {
    const next = JSON.stringify(notifyEmails.filter(e => e !== email))
    try {
      await db.updateSettings({ notify_emails: next })
      commit('notify_emails', next)
    } catch { /* leave the list as-is; user can retry */ }
  }

  // Client-facing emails — off by default (anything but the literal string
  // 'false' counts as off), toggled instantly like Loyalty.
  const clientEmailsOn = settings?.client_emails_disabled === 'false'
  const [ceSwitching, setCeSwitching] = useState(false)
  const [ceError, setCeError] = useState('')

  async function toggleClientEmails() {
    const next = clientEmailsOn ? 'true' : 'false'
    setCeSwitching(true)
    setCeError('')
    try {
      await db.updateSettings({ client_emails_disabled: next })
      commit('client_emails_disabled', next)
    } catch (err) {
      setCeError(err.message || t.ad_switchFail)
    } finally {
      setCeSwitching(false)
    }
  }

  // Online-account security emails (verify email, change email, forgot password, alerts) — off by default.
  const acctSecOn = settings?.account_email_security === 'true'
  const [acctBusy, setAcctBusy] = useState(false)
  const [acctError, setAcctError] = useState('')
  // "Continue with Google" for client accounts — off by default, needs the Google keys on the server.
  const googleOn = settings?.google_signin === 'true'
  const [googleBusy, setGoogleBusy] = useState(false)
  const [googleError, setGoogleError] = useState('')
  async function toggleGoogle(on) {
    const next = on ? 'true' : 'false'
    setGoogleBusy(true); setGoogleError('')
    try { await db.updateSettings({ google_signin: next }); commit('google_signin', next) }
    catch (err) { setGoogleError(err.message || t.ad_switchFail) }
    finally { setGoogleBusy(false) }
  }
  async function toggleAcctSec(on) {
    const next = on ? 'true' : 'false'
    setAcctBusy(true); setAcctError('')
    try { await db.updateSettings({ account_email_security: next }); commit('account_email_security', next) }
    catch (err) { setAcctError(err.message || t.ad_switchFail) }
    finally { setAcctBusy(false) }
  }

  // Client email extras (address, map link, "More info") — saved right away
  // from their own panel, like the notification emails.
  const [emailSetupOpen, setEmailSetupOpen] = useState(false)

  function openEmailSetup() { setEmailSetupOpen(o => !o) }
  const emailSetupDirty = !!baseline && JSON.stringify(emailSetup) !== JSON.stringify(emailSetupFrom(baseline))

  // Validates + saves the email details (throws a message the Save bar shows).
  async function saveEmailSetup() {
    const mapsUrl = emailSetup.mapsUrl.trim()
    if (mapsUrl && !/^https:\/\/\S+$/i.test(mapsUrl)) { setEmailSetupOpen(true); throw new Error(t.ad_ceMapsBad) }
    const websiteUrl = emailSetup.websiteUrl.trim()
    if (websiteUrl && !/^https?:\/\/\S+$/i.test(websiteUrl)) { setEmailSetupOpen(true); throw new Error(t.ad_ceWebBad) }
    const patch = {
      salon_address: emailSetup.address.trim(), salon_maps_url: mapsUrl, salon_phone: emailSetup.phone.trim(), client_email_extra: emailSetup.extra,
      salon_website_url: websiteUrl, salon_website_label: emailSetup.websiteLabel.trim(),
    }
    await db.updateSettings(patch)
    Object.entries(patch).forEach(([k, v]) => commit(k, v, true))
    setEmailSetup(emailSetupFrom({ ...baseline, ...patch }))
  }

  // Per-email switches — each saves immediately (app_settings.email_prefs JSON).
  const emailPrefs = parseEmailPrefs(settings?.email_prefs)
  const [prefBusy, setPrefBusy] = useState('')
  const [prefError, setPrefError] = useState('')
  async function toggleEmailPref(key, on) {
    const next = JSON.stringify({ ...emailPrefs, [key]: on })
    setPrefBusy(key); setPrefError('')
    try { await db.updateSettings({ email_prefs: next }); commit('email_prefs', next) }
    catch (err) { setPrefError(err.message || t.ad_switchFail) }
    finally { setPrefBusy('') }
  }

  // Logo for the bottom of client emails — uploads and saves immediately.
  const logoInput = useRef(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState('')
  async function pickLogo(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoBusy(true); setLogoError('')
    try { commit('salon_logo_url', await db.uploadSalonLogo(file)) }
    catch (err) { setLogoError(err.message || t.ad_saveFailed) }
    finally { setLogoBusy(false) }
  }
  async function removeLogo() {
    setLogoBusy(true); setLogoError('')
    try { await db.updateSettings({ salon_logo_url: '' }); commit('salon_logo_url', '') }
    catch (err) { setLogoError(err.message || t.ad_saveFailed) }
    finally { setLogoBusy(false) }
  }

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
      commit('loyalty_enabled', next)
      notifyLoyaltyChanged()
    } catch (err) {
      setSwitchError(err.message || t.ad_switchFail)
    } finally {
      setSwitching(false)
    }
  }

  // Main form: only the keys that changed since the last save.
  const changedKeys = settings && baseline
    ? Object.keys(settings).filter(k => JSON.stringify(settings[k] ?? null) !== JSON.stringify(baseline[k] ?? null))
    : []
  const dirty = changedKeys.length > 0 || emailSetupDirty

  function saveAll(e) {
    e?.preventDefault()
    if (!dirty) return
    return runSave(async () => {
      if (changedKeys.length) {
        // number boxes keep what is being typed as text; save them as numbers (empty = 0)
        const patch = Object.fromEntries(changedKeys.map(k => [k, NUMBER_KEYS.includes(k) ? (parseFloat(settings[k]) || 0) : settings[k]]))
        try { await db.updateSettings(patch) } catch (err) { throw new Error(err.message || t.ad_saveFailed, { cause: err }) }
        setBaseline(b => ({ ...b, ...patch }))
        notifyLoyaltyChanged()
      }
      if (emailSetupDirty) await saveEmailSetup()
    })
  }

  function discardAll() {
    setSettings(s => ({ ...s, ...baseline }))
    setEmailSetup(emailSetupFrom(baseline))
  }

  if (loading || !settings) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">{{ salon: t.nav_setSalon, emails: t.nav_setEmails, loyalty: t.nav_setLoyalty }[section]}</h1>
      <p className="text-sm text-gray-500 mb-6">{{ salon: t.set_salonD, emails: t.set_emailsD, loyalty: t.set_loyaltyD }[section]}</p>

      {section === 'salon' && <>
        <ResetRequestBanner salonName={settings.salon_name || ''} />
        <TrialReset /> {/* TRIAL REPO ONLY */}
        <SetupChecklist />
        <WalkinSwitch />
      </>}

      {(section === 'salon' || section === 'loyalty') && (
      <form onSubmit={saveAll} className="flex flex-col gap-5">

        {section === 'salon' && <>
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
            <Settings2 size={16} /> {t.ad_global}
          </h2>
          <div className="flex flex-col gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_salonName}</label>
              <input
                value={settings.salon_name || ''}
                onChange={e => set('salon_name', e.target.value)}
                placeholder={fill(t.ad_eg, { x: 'Glamour Nails' })}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            {/* Same fields as Emails -> email details (salon_address / salon_maps_url): Directions on the client's account page + emails */}
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1"><MapPin size={14} /> {t.ad_ceAddress}</label>
              <input value={emailSetup.address} maxLength={200} onChange={e => setEmailSetup(s => ({ ...s, address: e.target.value }))}
                placeholder="859 Example St, Toronto, ON M1M 1M1"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              <p className="text-xs text-gray-400 mt-1">{t.ad_salonAddressHint}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.ad_ceMaps}</label>
              <input value={emailSetup.mapsUrl} maxLength={500} inputMode="url" onChange={e => setEmailSetup(s => ({ ...s, mapsUrl: e.target.value }))}
                placeholder="https://maps.app.goo.gl/..."
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              <p className="text-xs text-gray-400 mt-1">{t.ad_ceMapsHint}</p>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1"><Phone size={14} /> {t.ad_salonPhone}</label>
              <PhoneField value={emailSetup.phone} onChange={v => setEmailSetup(s => ({ ...s, phone: v }))} placeholder="416-555-0100"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              <p className="text-xs text-gray-400 mt-1">{t.ad_salonPhoneHint}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_taxRate}</label>
              <input
                type="number" step="0.01" min="0" max="100"
                value={settings.tax_rate != null ? parseFloat((settings.tax_rate * 100).toFixed(4)) : ''}
                onChange={e => set('tax_rate', parseFloat(e.target.value) / 100)}
                placeholder={fill(t.ad_eg, { x: 13 })}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <p className="text-xs text-gray-400 mt-1">{t.ad_taxHint}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_tillFloat}</label>
              <input
                type="number" step="1" min="0"
                value={settings.till_float ?? 150}
                onChange={e => set('till_float', e.target.value)} onBlur={e => set('till_float', parseFloat(e.target.value) || 0)} onFocus={e => e.target.select()}
                placeholder={fill(t.ad_eg, { x: 150 })}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <p className="text-xs text-gray-400 mt-1">{t.ad_tillHint}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_varianceFlag}</label>
              <input
                type="number" step="1" min="0"
                value={settings.close_variance_flag ?? 10}
                onChange={e => set('close_variance_flag', e.target.value)} onBlur={e => set('close_variance_flag', parseFloat(e.target.value) || 0)} onFocus={e => e.target.select()}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
              <p className="text-xs text-gray-400 mt-1">{t.settings_varianceFlagHint}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.settings_currency}</label>
              <select
                value={settings.currency || 'CAD'}
                onChange={e => set('currency', e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              >
                <option value="CAD">{t.ad_cad}</option>
                <option value="USD">{t.ad_usd}</option>
              </select>
            </div>
          </div>
        </div>

        <h2 className="text-lg font-bold text-gray-800 mt-2">{t.ad_other}</h2>

        {/* ── Credit Card Surcharge ── */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
            <CreditCard size={16} /> {t.settings_creditSurcharge}
          </h2>
          <p className="text-xs text-gray-500 mb-4">
            {t.ad_surchargeD}
          </p>
          <div className="flex flex-col gap-4">
            <SettingRow label={t.ad_surchargeType}>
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
              label={t.ad_surchargeAmt}
              hint={(settings.credit_surcharge_mode ?? 'percent') === 'percent'
                ? t.ad_surchargePctH
                : t.ad_surchargeFixH}
            >
              <input
                type="number"
                step="0.01"
                min="0"
                max={(settings.credit_surcharge_mode ?? 'percent') === 'percent' ? 100 : undefined}
                value={settings.credit_surcharge_value ?? ''}
                onChange={e => set('credit_surcharge_value', e.target.value)} onBlur={e => set('credit_surcharge_value', parseFloat(e.target.value) || 0)} onFocus={e => e.target.select()}
                placeholder={t.ad_zeroOff}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            {parseFloat(settings.credit_surcharge_value) > 0 && (
              <p className="text-xs text-orange-700 bg-orange-50 rounded-lg px-3 py-2">
                {(settings.credit_surcharge_mode ?? 'percent') === 'percent'
                  ? fill(t.ad_surchargePctN, { x: settings.credit_surcharge_value })
                  : fill(t.ad_surchargeFixN, { x: parseFloat(settings.credit_surcharge_value).toFixed(2) })}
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
            {t.ad_cashDiscD}
          </p>
          <SettingRow label={t.ad_cashDiscLbl} hint={t.ad_cashDiscHint}>
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              value={settings.cash_discount_pct ?? ''}
              onChange={e => set('cash_discount_pct', e.target.value)} onBlur={e => set('cash_discount_pct', parseFloat(e.target.value) || 0)} onFocus={e => e.target.select()}
              placeholder={t.ad_zeroOff}
              className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </SettingRow>
          {parseFloat(settings.cash_discount_pct) > 0 && (
            <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-4">
              {fill(t.ad_cashDiscN, { x: settings.cash_discount_pct })}
            </p>
          )}
        </div>

        </>}

        {/* ── Loyalty Program ── */}
        {section === 'loyalty' && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-start justify-between gap-3 mb-1">
            <h2 className="font-semibold text-gray-800 flex items-center gap-2">
              <Gift size={16} /> {t.settings_loyalty}
            </h2>
            <LoyaltySwitch on={loyaltyOn} busy={switching} onChange={toggleLoyalty} t={t} />
          </div>
          <p className="text-xs text-gray-500 mb-4">
            {loyaltyOn ? t.ad_loyaltyOnD : t.ad_loyaltyOffD}
          </p>
          {switchError && <p className="text-xs text-red-600 mb-3">{switchError}</p>}
          <div className={`flex flex-col gap-4 ${loyaltyOn ? '' : 'opacity-60'}`}>
            <SettingRow label={t.settings_spendThreshold} hint={t.settings_spendHint}>
              <input
                type="number" step="1" min="0"
                value={settings.loyalty_spend_threshold ?? ''}
                onChange={e => set('loyalty_spend_threshold', parseFloat(e.target.value) || 0)}
                placeholder={t.ad_zeroOff}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            <SettingRow label={t.settings_creditValue} hint={t.settings_creditHint}>
              <input
                type="number" step="0.01" min="0"
                value={settings.loyalty_credit_value ?? ''}
                onChange={e => set('loyalty_credit_value', parseFloat(e.target.value) || 0)}
                placeholder={fill(t.ad_eg, { x: '10.00' })}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            <SettingRow label={t.ad_rewardGoal} hint={t.ad_rewardGoalH}>
              <input
                type="number" step="1" min="0"
                value={settings.loyalty_reward_goal ?? ''}
                onChange={e => set('loyalty_reward_goal', Math.max(0, parseInt(e.target.value, 10) || 0))}
                placeholder={t.ad_zeroOff}
                className="w-40 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </SettingRow>
            {parseFloat(settings.loyalty_spend_threshold) > 0 && parseFloat(settings.loyalty_credit_value) > 0 && (
              <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2">
                {fill(t.ad_loyaltyN, { a: parseFloat(settings.loyalty_spend_threshold).toFixed(0), b: parseFloat(settings.loyalty_credit_value).toFixed(2) })}
              </p>
            )}
          </div>
          <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">{t.ad_resetHint}</p>
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 text-sm font-medium hover:bg-red-50"
            >
              <RotateCcw size={14} /> {t.ad_resetBtn}
            </button>
          </div>
        </div>
        )}

        {/* Enter key saves; the floating Save bar is the button. */}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
      )}

      {section === 'emails' && <>
      <Link to="/clients/email" className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-pink-600 px-5 py-4 text-white hover:bg-pink-700">
        <span className="flex items-center gap-3 min-w-0">
          <Mail size={20} className="shrink-0" />
          <span className="min-w-0">
            <span className="block font-semibold">{t.ce_sendButton}</span>
            <span className="block text-xs text-white/80">{t.ce_sendButtonHint}</span>
          </span>
        </span>
        <span aria-hidden="true">→</span>
      </Link>
      {/* ── Notification Emails ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
          <Mail size={16} /> {t.ad_notifyEmails}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {t.ad_notifyEmailsD}
        </p>
        {notifyEmails.length === 0 ? (
          <p className="text-xs text-gray-400 mb-3">{t.ad_notifyEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-2 mb-4">
            {notifyEmails.map(email => (
              <li key={email} className="flex items-center justify-between gap-2 bg-gray-50 rounded-lg px-3 py-2">
                <span className="text-sm text-gray-700">{email}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveNotifyEmail(email)}
                  className="text-gray-400 hover:text-red-500"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={handleAddNotifyEmail} className="flex items-start gap-2">
          <div className="flex-1">
            <input
              type="email"
              value={newNotifyEmail}
              onChange={e => { setNewNotifyEmail(emailCase(e.target.value)); setNotifyError('') }}
              placeholder={fill(t.ad_eg, { x: 'owner@salon.com' })}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            {notifyError && <p className="text-xs text-red-600 mt-1">{notifyError}</p>}
          </div>
          <button
            type="submit"
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <Plus size={14} /> {t.ad_notifyAdd}
          </button>
        </form>
      </div>

      {/* ── Online account security emails ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5">
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Mail size={16} /> {t.ad_acctSec}</h2>
          <Switch on={acctSecOn} disabled={acctBusy} title={t.ad_acctSec} onChange={toggleAcctSec} />
        </div>
        <p className="text-xs text-gray-500">{acctSecOn ? t.ad_acctSecOnD : t.ad_acctSecOffD}</p>
        {acctError && <p className="text-xs text-red-600 mt-2">{acctError}</p>}
      </div>

      {/* ── Continue with Google ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5">
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="font-semibold text-gray-800">{t.ad_google}</h2>
          <Switch on={googleOn} disabled={googleBusy} title={t.ad_google} onChange={toggleGoogle} />
        </div>
        <p className="text-xs text-gray-500">{googleOn ? t.ad_googleOnD : t.ad_googleOffD}</p>
        {googleError && <p className="text-xs text-red-600 mt-2">{googleError}</p>}
      </div>

      {/* ── Client Confirmation Emails ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5">
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="font-semibold text-gray-800 flex items-center gap-2">
            <Mail size={16} /> {t.ad_clientEmails}
          </h2>
          <LoyaltySwitch on={clientEmailsOn} busy={ceSwitching} onChange={toggleClientEmails} t={t} />
        </div>
        <p className="text-xs text-gray-500">
          {clientEmailsOn ? t.ad_clientEmailsOnD : t.ad_clientEmailsOffD}
        </p>
        {ceError && <p className="text-xs text-red-600 mt-2">{ceError}</p>}

        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="text-sm font-semibold text-gray-800">{t.ad_epTitle}</p>
          <p className="text-xs text-gray-500 mb-3">{t.ad_epHint}</p>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
            {['staff', 'client'].map(group => (
              <div key={group}>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{group === 'staff' ? t.ad_epStaff : t.ad_epClient}</p>
                <p className="text-[11px] text-gray-400 mb-2">{group === 'staff' ? t.ad_epStaffNote : (clientEmailsOn ? t.ad_epClientNote : t.ad_epClientOff)}</p>
                <div className="flex flex-col gap-2">
                  {EMAIL_TYPES.filter(x => x.group === group).map(({ key }) => (
                    <label key={key} className={`flex items-center justify-between gap-3 text-sm ${group === 'client' && !clientEmailsOn ? 'text-gray-400' : 'text-gray-700'}`}>
                      <span>{t['ad_ep_' + key]}</span>
                      <Switch on={emailPrefs[key]} disabled={prefBusy === key} title={t['ad_ep_' + key]}
                        onChange={on => toggleEmailPref(key, on)} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {prefError && <p className="text-xs text-red-600 mt-2">{prefError}</p>}
        </div>

        <button type="button" onClick={openEmailSetup}
          className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Settings2 size={14} /> {emailSetupOpen ? t.ad_ceSetupClose : t.ad_ceSetup}
        </button>
        {emailSetupOpen && (
          <form onSubmit={saveAll} className="mt-4 border-t border-gray-100 pt-4 flex flex-col gap-4">
            <p className="text-xs text-gray-500">{t.ad_ceSetupD}</p>
            <details className="rounded-lg border border-pink-100 bg-pink-50/60 px-4 py-3 text-sm text-gray-700 [&_summary::-webkit-details-marker]:hidden">
              <summary className="cursor-pointer select-none font-semibold text-pink-700 list-none flex items-center gap-1.5">
                <span aria-hidden>ⓘ</span> {t.ad_ceHowTitle}
              </summary>
              <ol className="list-decimal pl-5 mt-3 space-y-2 text-[13px] leading-relaxed">
                <li><b>{t.ad_ceHow1T}</b> {t.ad_ceHow1}</li>
                <li><b>{t.ad_ceHow2T}</b> {t.ad_ceHow2}
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    <li>{t.ad_ceHow2a}</li>
                    <li>{t.ad_ceHow2b}</li>
                  </ul>
                </li>
                <li><b>{t.ad_ceHow3T}</b> {t.ad_ceHow3}</li>
                <li><b>{t.ad_ceHowWebT}</b> {t.ad_ceHowWeb}</li>
                <li><b>{t.ad_ceHowLogoT}</b> {t.ad_ceHowLogo}</li>
                <li><b>{t.ad_ceHow4T}</b> {t.ad_ceHow4}</li>
                <li><b>{t.ad_ceHow5T}</b> {t.ad_ceHow5}</li>
              </ol>
              <p className="mt-3 text-[12px] text-gray-500">{t.ad_ceHowNote}</p>
            </details>
            <SettingRow label={<span className="inline-flex items-center gap-1.5"><MapPin size={14} /> {t.ad_ceAddress}</span>} hint={t.ad_ceAddressHint}>
              <input value={emailSetup.address} maxLength={200} onChange={e => setEmailSetup(s => ({ ...s, address: e.target.value }))}
                placeholder="859 Example St, Toronto, ON M1M 1M1"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
            </SettingRow>
            <SettingRow label={t.ad_ceMaps} hint={t.ad_ceMapsHint}>
              <input value={emailSetup.mapsUrl} maxLength={500} inputMode="url" onChange={e => setEmailSetup(s => ({ ...s, mapsUrl: e.target.value }))}
                placeholder="https://maps.app.goo.gl/..."
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
            </SettingRow>
            <SettingRow label={<span className="inline-flex items-center gap-1.5"><Globe size={14} /> {t.ad_ceWeb}</span>} hint={t.ad_ceWebHint}>
              <div className="grid sm:grid-cols-2 gap-2">
                <input value={emailSetup.websiteUrl} maxLength={500} inputMode="url" onChange={e => setEmailSetup(s => ({ ...s, websiteUrl: e.target.value }))}
                  placeholder="https://www.yoursalon.com" aria-label={t.ad_ceWebUrl}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
                <input value={emailSetup.websiteLabel} maxLength={80} onChange={e => setEmailSetup(s => ({ ...s, websiteLabel: e.target.value }))}
                  placeholder={t.ad_ceWebLabelPh} aria-label={t.ad_ceWebLabel} disabled={!!settings?.salon_logo_url}
                  title={settings?.salon_logo_url ? t.ad_ceWebLogoNote : undefined}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              </div>
              {emailSetup.websiteUrl.trim() && (settings?.salon_logo_url
                ? <p className="text-xs text-gray-500 mt-1.5">{t.ad_ceWebLogoNote}</p>
                : <p className="text-xs text-gray-500 mt-1.5">{t.ad_ceWebPreview} <span className="text-pink-700 underline">{emailSetup.websiteLabel.trim() || emailSetup.websiteUrl.trim().replace(/^https?:\/\//i, '')}</span></p>
              )}
            </SettingRow>
            <SettingRow label={<span className="inline-flex items-center gap-1.5"><ImageIcon size={14} /> {t.ad_ceLogo}</span>} hint={t.ad_ceLogoHint}>
              <div className="flex items-center gap-3 flex-wrap">
                {settings?.salon_logo_url
                  ? <img src={settings.salon_logo_url} alt="" className="h-14 max-w-[160px] object-contain rounded border border-gray-200 bg-white p-1" />
                  : <span className="text-xs text-gray-400">{t.ad_ceLogoNone}</span>}
                <button type="button" disabled={logoBusy} onClick={() => logoInput.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                  {logoBusy ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />} {settings?.salon_logo_url ? t.ad_ceLogoReplace : t.ad_ceLogoUpload}
                </button>
                {settings?.salon_logo_url && (
                  <button type="button" disabled={logoBusy} onClick={removeLogo} className="text-sm text-red-600 hover:underline disabled:opacity-60">{t.ad_ceLogoRemove}</button>
                )}
                <input ref={logoInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickLogo} className="hidden" />
              </div>
              {logoError && <p className="text-xs text-red-600 mt-1">{logoError}</p>}
            </SettingRow>
            <SettingRow label={t.ad_ceExtra} hint={t.ad_ceExtraHint}>
              <RichTextEditor value={emailSetup.extra} onChange={v => setEmailSetup(s => ({ ...s, extra: v }))}
                placeholder={t.ad_ceExtraPh} disabled={saveState.saving} />
            </SettingRow>
            <p className="text-[11px] text-gray-400">{t.ad_ceButtonsNote}</p>
            <p className="text-[11px] text-gray-500">{t.ad_ceSaveBarNote}</p>
            <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
          </form>
        )}
      </div>

      </>}

      {/* ── Discount Presets ── (Salon & payments) */}
      {section === 'salon' && (
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5">
        <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
          <Tag size={16} /> {t.ad_presets}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {t.ad_presetsD}
        </p>

        {/* Existing presets */}
        {presets.length > 0 && (
          <div className="flex flex-col gap-2 mb-4">
            {presets.map((p, pi) => (
              <div key={p.id} {...presetSort.rowProps(pi)} className={`flex items-center justify-between pl-1 pr-3 py-2 bg-gray-50 rounded-lg text-sm ${presetSort.rowClass(pi)}`}>
                <span className="flex items-center gap-1 min-w-0">
                  {presets.length > 1 && <><DragHandle {...presetSort.handleProps(pi)} title={t.sv_drag} /><OrderArrows onUp={presetSort.up(pi)} onDown={presetSort.down(pi)} /></>}
                  <span className="font-medium text-gray-800 truncate">{p.name}</span>
                </span>
                <div className="flex items-center gap-3">
                  <span className="text-gray-500">
                    {fill(t.ad_presetOff, { x: p.mode === 'percent' ? `${parseFloat(p.value)}%` : `${parseFloat(p.value).toFixed(2)}` })}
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
              placeholder={t.ad_presetName}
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
              placeholder={newPreset.mode === 'percent' ? fill(t.ad_eg, { x: 10 }) : '0.00'}
              value={newPreset.value}
              onChange={e => setNewPreset(p => ({ ...p, value: e.target.value }))}
              className="w-24 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <button
              type="submit"
              className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 shrink-0"
            >
              <Plus size={15} /> {t.ad_add}
            </button>
          </div>
          {presetError && <p className="text-xs text-red-600">{presetError}</p>}
        </form>
      </div>
      )}

      {resetOpen && <ResetCreditsModal onClose={() => setResetOpen(false)} />}

      {/* Which core this portal runs (src/version.js) — compare across salons after a Core update */}
      {section === 'salon' && (
        <p className="mt-10 text-center text-xs text-gray-400">
          {fill(t.set_version, { v: CORE_VERSION })}
          {BUILD_TIME && <> · {fill(t.set_versionBuilt, { date: new Date(BUILD_TIME).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })}</>}
          {BUILD_SHA && <> · <span className="font-mono">{BUILD_SHA}</span></>}
        </p>
      )}
      {section === 'salon' && <UpdateCheck />}

      <SaveBar dirty={dirty} {...saveState} onSave={() => saveAll()} onDiscard={discardAll} />
    </div>
  )
}

function LoyaltySwitch({ on, busy, onChange, t }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={onChange}
      className="shrink-0 inline-flex items-center gap-2 text-sm font-medium disabled:opacity-50"
    >
      <span className={on ? 'text-green-700' : 'text-gray-500'}>{on ? t.ad_on : t.ad_off}</span>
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
  const { t } = useLanguage()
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
      if (authErr) { setError(t.ad_wrongPw); return }
      setDone(await db.resetAllLoyaltyCredits())
    } catch (err) {
      setError(err.message || t.ad_resetFail)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className="text-lg font-bold text-gray-900 mb-2">{t.ad_resetDone}</h2>
            <p className="text-sm text-gray-600 mb-5">
              {done.clients > 0
                ? fill(t.ad_resetCleared, { n: done.clients })
                : t.ad_resetNone}
            </p>
            <button onClick={onClose} className="w-full bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700">{t.ad_done}</button>
          </>
        ) : (
          <form onSubmit={handleReset} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center"><Lock size={16} className="text-red-600" /></div>
              <h2 className="text-lg font-bold text-gray-900">{t.ad_resetTitle}</h2>
            </div>
            <p className="text-sm text-gray-600">
              {t.ad_resetWarn}
            </p>
            <label className="text-sm text-gray-700">
              {t.ad_typeA} <span className="font-semibold">RESET</span> {t.ad_typeB}
              <input
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
              />
            </label>
            <label className="text-sm text-gray-700">
              {t.ad_adminPw}
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
              />
            </label>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex gap-2 mt-1">
              <button type="button" onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">{t.ad_cancel}</button>
              <button
                type="submit"
                disabled={busy || !password || confirmText.trim().toUpperCase() !== 'RESET'}
                className="flex-1 bg-red-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? t.ad_resetting : t.ad_resetGo}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
