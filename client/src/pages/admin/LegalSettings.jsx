import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Shield, FileText, Mail, Info } from 'lucide-react'
import { db } from '../../lib/db.js'
import { fmt, torontoToday } from '../../utils/calculations.js'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import SaveBar, { useSaveStatus } from '../../components/SaveBar.jsx'
import RichTextEditor from '../../components/RichTextEditor.jsx'
import LegalDocument from '../../components/LegalDocument.jsx'
import { legalInfoFromSettings, privacyPolicy, termsOfService } from '../../utils/legal.mjs'
import { sanitizeRich, richIsEmpty } from '../../utils/richText.mjs'
import { isValidEmail } from '../../utils/notifyEmails.mjs'
import PhoneField from '../../components/PhoneField.jsx'
import { emailCase } from '../../utils/textCase.mjs'

// Settings → Privacy & terms. The documents themselves are built by
// utils/legal.mjs (shared with the booking API); this page only stores the
// owner's contact details and optional extra / replacement text.

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

const EMPTY = {
  legal_contact_email: '', legal_contact_phone: '',
  legal_privacy_extra: '', legal_terms_extra: '',
  legal_privacy_custom: '', legal_terms_custom: '',
  privacyOwn: false, termsOwn: false,
}

function fromSettings(s) {
  const d = { ...EMPTY }
  for (const k of Object.keys(EMPTY)) if (typeof s[k] === 'string') d[k] = s[k]
  d.privacyOwn = !richIsEmpty(sanitizeRich(d.legal_privacy_custom))
  d.termsOwn = !richIsEmpty(sanitizeRich(d.legal_terms_custom))
  return d
}

/** What gets written to app_settings (own text only kept while "My own text" is chosen). */
function toSettings(d) {
  return {
    legal_contact_email: d.legal_contact_email.trim(),
    legal_contact_phone: d.legal_contact_phone.trim(),
    legal_privacy_extra: d.legal_privacy_extra,
    legal_terms_extra: d.legal_terms_extra,
    legal_privacy_custom: d.privacyOwn ? d.legal_privacy_custom : '',
    legal_terms_custom: d.termsOwn ? d.legal_terms_custom : '',
  }
}

function Card({ icon: Icon, title, desc, children }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Icon size={16} /> {title}</h2>
      {desc && <p className="text-xs text-gray-500 mt-1">{desc}</p>}
      <div className="mt-4">{children}</div>
    </div>
  )
}

export default function LegalSettings() {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [draft, setDraft] = useState(EMPTY)
  const [saved, setSaved] = useState(EMPTY)
  const [loadError, setLoadError] = useState('')
  const [saveState, runSave] = useSaveStatus()

  useEffect(() => {
    db.getSettings()
      .then(s => { const d = fromSettings(s); setSettings(s); setDraft(d); setSaved(d) })
      .catch(err => setLoadError(err.message))
  }, [])

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }))
  const dirty = JSON.stringify(toSettings(draft)) !== JSON.stringify(toSettings(saved)) ||
    draft.privacyOwn !== saved.privacyOwn || draft.termsOwn !== saved.termsOwn
  const emailOk = !draft.legal_contact_email.trim() || isValidEmail(draft.legal_contact_email.trim())

  // Preview = exactly what the booking pages will show once saved
  const info = useMemo(() => legalInfoFromSettings({ ...(settings ?? {}), ...toSettings(draft) }), [settings, draft])

  function save() {
    if (!dirty) return
    const snapshot = draft
    return runSave(async () => {
      if (!emailOk) throw new Error(t.lg_badEmail)
      if (snapshot.privacyOwn && richIsEmpty(sanitizeRich(snapshot.legal_privacy_custom))) throw new Error(`${t.lg_privacyTitle}: ${t.lg_ownEmpty}`)
      if (snapshot.termsOwn && richIsEmpty(sanitizeRich(snapshot.legal_terms_custom))) throw new Error(`${t.lg_termsTitle}: ${t.lg_ownEmpty}`)
      const values = { ...toSettings(snapshot), legal_updated: torontoToday() }
      try { await db.updateSettings(values) } catch (err) { throw new Error(err.message || t.ad_saveFailed, { cause: err }) }
      setSettings(s => ({ ...s, ...values }))
      setSaved(snapshot)
    })
  }

  if (loadError) return <p className="text-sm text-red-600 text-center py-16">{loadError}</p>
  if (!settings) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>

  const cutoff = info.cutoffHours
  return (
    <div className="max-w-3xl mx-auto pb-24">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold text-gray-900">{t.nav_setLegal}</h1>
        <div className="flex gap-4 text-sm">
          <a href="/book/privacy" target="_blank" rel="noopener noreferrer" className="text-pink-600 hover:underline inline-flex items-center gap-1">{t.lg_viewPrivacy} <ExternalLink size={13} /></a>
          <a href="/book/terms" target="_blank" rel="noopener noreferrer" className="text-pink-600 hover:underline inline-flex items-center gap-1">{t.lg_viewTerms} <ExternalLink size={13} /></a>
        </div>
      </div>
      <p className="text-sm text-gray-500 mt-1">{t.lg_intro}</p>
      <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mt-3 mb-6">{t.lg_lawyer}</p>

      <div className="flex flex-col gap-5">
        <Card icon={Mail} title={t.lg_contactTitle} desc={t.lg_contactDesc}>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="block font-medium text-gray-700 mb-1">{t.lg_email}</span>
              <input type="email" value={draft.legal_contact_email} onChange={e => set('legal_contact_email', emailCase(e.target.value))}
                className={`${INPUT} w-full ${emailOk ? '' : 'border-red-400'}`} placeholder="hello@yoursalon.ca" />
            </label>
            <label className="text-sm">
              <span className="block font-medium text-gray-700 mb-1">{t.lg_phone}</span>
              <PhoneField value={draft.legal_contact_phone} onChange={v => set('legal_contact_phone', v)}
                className={`${INPUT} w-full`} />
            </label>
          </div>
          {!emailOk && <p className="text-xs text-red-600 mt-1">{t.lg_badEmail}</p>}
          {!draft.legal_contact_email.trim() && !draft.legal_contact_phone.trim() && (
            <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mt-3">{t.lg_contactMissing}</p>
          )}

          <div className="mt-4 rounded-lg bg-gray-50 border border-gray-200 px-4 py-3 text-xs text-gray-600">
            <p className="font-semibold text-gray-700 flex items-center gap-1.5 mb-1.5"><Info size={13} /> {t.lg_usesTitle}</p>
            <ul className="space-y-0.5">
              <li>{t.lg_usesName}: <strong>{info.salonName}</strong> · <Link to="/admin/settings" className="text-pink-600 hover:underline">{t.nav_setSalon}</Link></li>
              <li>{t.lg_usesAddress}: {info.address ? <strong>{info.address}</strong> : t.lg_usesAddressNone} · <Link to="/admin/emails" className="text-pink-600 hover:underline">{t.nav_setEmails}</Link></li>
              <li>{t.lg_usesCutoff}: <strong>{fill(t.lg_usesCutoffN, { n: cutoff })}</strong> · <Link to="/admin/appointments" className="text-pink-600 hover:underline">{t.nav_setBooking}</Link></li>
              <li>{t.lg_usesApproval}: <strong>{info.approvalThreshold > 0 ? fill(t.lg_usesApprovalN, { x: fmt(info.approvalThreshold) }) : t.lg_usesApprovalNone}</strong></li>
              <li>{t.lg_usesTracking}: <strong>{info.analytics ? t.lg_usesTrackingOn : t.lg_usesTrackingOff}</strong></li>
            </ul>
            <p className="mt-1.5 text-gray-500">{t.lg_usesNote}</p>
          </div>
        </Card>

        <DocCard
          icon={Shield} title={t.lg_privacyTitle}
          own={draft.privacyOwn} onOwn={v => set('privacyOwn', v)}
          extra={draft.legal_privacy_extra} onExtra={v => set('legal_privacy_extra', v)}
          extraLabel={t.lg_extraPrivacy} extraHint={fill(t.lg_extraPrivacyH, { salon: info.salonName })}
          custom={draft.legal_privacy_custom} onCustom={v => set('legal_privacy_custom', v)}
          doc={privacyPolicy(info)}
        />
        <DocCard
          icon={FileText} title={t.lg_termsTitle}
          own={draft.termsOwn} onOwn={v => set('termsOwn', v)}
          extra={draft.legal_terms_extra} onExtra={v => set('legal_terms_extra', v)}
          extraLabel={t.lg_extraTerms} extraHint={t.lg_extraTermsH}
          custom={draft.legal_terms_custom} onCustom={v => set('legal_terms_custom', v)}
          doc={termsOfService(info)}
        />
      </div>

      <SaveBar dirty={dirty} {...saveState} onSave={save} onDiscard={() => setDraft(saved)} />
    </div>
  )
}

function DocCard({ icon, title, own, onOwn, extra, onExtra, extraLabel, extraHint, custom, onCustom, doc }) {
  const { t } = useLanguage()
  const [preview, setPreview] = useState(false)
  const option = (value, label, hint) => (
    <label className={`flex-1 flex gap-2.5 items-start rounded-lg border px-3 py-2.5 cursor-pointer ${own === value ? 'border-pink-500 bg-pink-50' : 'border-gray-200 hover:bg-gray-50'}`}>
      <input type="radio" checked={own === value} onChange={() => onOwn(value)} className="mt-0.5 accent-pink-600" />
      <span>
        <span className="block text-sm font-medium text-gray-800">{label}</span>
        <span className="block text-xs text-gray-500">{hint}</span>
      </span>
    </label>
  )
  return (
    <Card icon={icon} title={title}>
      <div className="flex flex-col sm:flex-row gap-2">
        {option(false, t.lg_modeStandard, t.lg_modeStandardH)}
        {option(true, t.lg_modeOwn, t.lg_modeOwnH)}
      </div>

      <div className="mt-4">
        {own ? (
          <>
            <p className="text-sm font-medium text-gray-700 mb-1">{t.lg_ownLabel}</p>
            <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2 mb-2">{t.lg_ownWarn}</p>
            <RichTextEditor value={custom} onChange={onCustom} />
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-gray-700">{extraLabel}</p>
            <p className="text-xs text-gray-500 mb-2">{extraHint}</p>
            <RichTextEditor value={extra} onChange={onExtra} />
          </>
        )}
      </div>

      <button type="button" onClick={() => setPreview(p => !p)} className="mt-4 text-sm font-medium text-pink-600 hover:underline">
        {preview ? t.lg_hidePreview : t.lg_showPreview}
      </button>
      {preview && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-5 max-h-[32rem] overflow-y-auto">
          <LegalDocument doc={doc} />
        </div>
      )}
    </Card>
  )
}
