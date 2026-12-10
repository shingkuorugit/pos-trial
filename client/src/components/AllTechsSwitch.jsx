import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import Switch from './Switch.jsx'
import { toast } from './Toast.jsx'

/**
 * Owner switch "All techs do all services" (app_settings.all_techs_all_services,
 * migration 064). Shown on Admin → Services and Admin → Nail Techs.
 * On: every active tech can do every active service, now and for anything added later.
 * Off: the links already made are kept; choose per service again.
 */
export default function AllTechsSwitch({ onChanged }) {
  const { t } = useLanguage()
  const [on, setOn] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    db.getSettings().then(s => { if (alive) setOn(String(s?.all_techs_all_services) === 'true') }).catch(() => {})
    return () => { alive = false }
  }, [])

  async function change(next) {
    if (next && !window.confirm(t.at_confirm)) return
    setBusy(true)
    try {
      await db.setAllTechsAllServices(next)
      setOn(next)
      toast(next ? t.at_done : t.at_off)
      onChanged?.()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }

  if (on === null) return null
  return (
    <label className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 mb-4">
      <Switch on={on} onChange={change} disabled={busy} />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900">{t.at_button}</span>
        <span className="block text-xs text-gray-500">{on ? t.at_onHint : t.at_offHint}</span>
      </span>
    </label>
  )
}
