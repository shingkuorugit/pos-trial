import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, Clock3, EyeOff, ShieldCheck, AlertTriangle, History } from 'lucide-react'
import { db } from '../../lib/db.js'
import { useLanguage } from '../../context/LanguageContext'
import Switch from '../../components/Switch.jsx'
import { toast } from '../../components/Toast.jsx'
import { notifySecurityChanged } from '../../hooks/useSecurity.js'
import { parseIdleMinutes, IDLE_CHOICES } from '../../utils/security.mjs'

/**
 * The security options, shown at the bottom of Admin → Logins & Security. Every switch here is OFF by default and saves at once, so a simple
 * salon is never forced into extra steps. Always-on protections are listed at the bottom.
 */
export default function SecurityOptions() {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [busy, setBusy] = useState('')

  useEffect(() => { db.getSettings().then(setSettings).catch(() => setSettings({})) }, [])
  if (!settings) return <p className="text-sm text-gray-400">…</p>

  async function save(key, value) {
    setBusy(key)
    try {
      await db.updateSettings({ [key]: value })
      setSettings(s => ({ ...s, [key]: value }))
      notifySecurityChanged()
      toast(t.sec_saved)
    } catch (e) { toast(e.message || String(e), 'error') }
    setBusy('')
  }

  const idleMin = parseIdleMinutes(settings.idle_logout_min)
  const hideOn = String(settings.hide_client_contact ?? '').toLowerCase() === 'true'
  const loginOn = String(settings.login_tracking ?? '').toLowerCase() === 'true'
  const reviewOn = String(settings.staff_review_enabled ?? '').toLowerCase() === 'true'
  const defaultCode = String(settings.walkin_enabled) === 'true' && String(settings.kiosk_access_code_default) === 'true'

  return (
    <div className="flex flex-col gap-5 mt-10 pt-8 border-t border-gray-200">
      <div>
        <h2 className="text-xl font-bold text-gray-900 mb-1">{t.nav_setSecurity}</h2>
        <p className="text-sm text-gray-500">{t.set_securityD}</p>
      </div>

      {defaultCode && (
        <Link to="/admin/checkout" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <span>{t.sec_defaultCode}</span>
        </Link>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Clock3 size={16} /> {t.sec_idleTitle}</h2>
            <p className="text-xs text-gray-500 mt-1">{t.sec_idleD}</p>
          </div>
          <Switch on={idleMin > 0} disabled={busy === 'idle_logout_min'} title={t.sec_idleTitle}
            onChange={on => save('idle_logout_min', on ? '30' : '')} />
        </div>
        {idleMin > 0 && (
          <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
            {t.sec_idleAfter}
            <select value={idleMin} disabled={busy === 'idle_logout_min'} onChange={e => save('idle_logout_min', e.target.value)}
              className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
              {[...new Set([...IDLE_CHOICES, idleMin])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{m} {t.sec_minutes}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-gray-800 flex items-center gap-2"><EyeOff size={16} /> {t.sec_hideTitle}</h2>
            <p className="text-xs text-gray-500 mt-1">{t.sec_hideD}</p>
          </div>
          <Switch on={hideOn} disabled={busy === 'hide_client_contact'} title={t.sec_hideTitle}
            onChange={on => save('hide_client_contact', on ? 'true' : 'false')} />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><History size={16} /> {t.sec_logTitle}</h2>
          <p className="text-xs text-gray-500 mt-1">{t.sec_logD} <Link to="/activity" className="text-pink-600 hover:underline">{t.nav_setActivity}</Link></p>
        </div>
        <div className="flex items-start justify-between gap-3 border-t border-gray-100 pt-4">
          <div>
            <p className="text-sm font-medium text-gray-800">{t.sec_loginTitle}</p>
            <p className="text-xs text-gray-500 mt-0.5">{t.sec_loginD}</p>
          </div>
          <Switch on={loginOn} disabled={busy === 'login_tracking'} title={t.sec_loginTitle}
            onChange={on => save('login_tracking', on ? 'true' : 'false')} />
        </div>
        <div className="flex items-start justify-between gap-3 border-t border-gray-100 pt-4">
          <div>
            <p className="text-sm font-medium text-gray-800">{t.sec_reviewTitle}</p>
            <p className="text-xs text-gray-500 mt-0.5">{t.sec_reviewD}</p>
          </div>
          <Switch on={reviewOn} disabled={busy === 'staff_review_enabled'} title={t.sec_reviewTitle}
            onChange={on => save('staff_review_enabled', on ? 'true' : 'false')} />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-800 flex items-center gap-2 mb-2"><ShieldCheck size={16} /> {t.sec_alwaysTitle}</h2>
        <ul className="list-disc pl-5 text-sm text-gray-600 space-y-1">
          <li>{t.sec_always1}</li>
          <li>{t.sec_always2} <Link to="/activity" className="text-pink-600 hover:underline">{t.nav_setActivity}</Link></li>
          <li>{t.sec_always3}</li>
          <li>{t.sec_always4}</li>
        </ul>
        <p className="text-xs text-gray-500 mt-3 flex items-center gap-1.5"><Lock size={12} /> {t.sec_acctEmails} <Link to="/admin/emails" className="text-pink-600 hover:underline">{t.nav_setEmails}</Link></p>
      </div>
    </div>
  )
}
