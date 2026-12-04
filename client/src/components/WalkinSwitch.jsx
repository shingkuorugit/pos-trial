import { useEffect, useState } from 'react'
import { ShoppingBag } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import Switch from './Switch.jsx'
import { toast } from './Toast.jsx'
import { isWalkinOn, notifyWalkinChanged } from '../hooks/useWalkin.js'

/** Admin → Settings → Salon & payments: turn the big-button checkout on or off (saves at once). */
export default function WalkinSwitch() {
  const { t } = useLanguage()
  const [on, setOn] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { db.getSettings().then(s => setOn(isWalkinOn(s))).catch(() => setOn(false)) }, [])
  if (on === null) return null

  async function change(next) {
    setBusy(true)
    try {
      await db.updateSettings({ walkin_enabled: next ? 'true' : 'false' })
      setOn(next)
      notifyWalkinChanged()
      toast(next ? t.wk_switchOnDone : t.wk_switchOffDone)
    } catch (e) { toast(e.message || String(e), 'error') }
    setBusy(false)
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5 flex items-start gap-4">
      <ShoppingBag size={20} className="text-pink-600 mt-0.5 shrink-0" />
      <div className="flex-1">
        <h2 className="font-semibold text-gray-900">{t.wk_switchTitle}</h2>
        <p className="text-sm text-gray-500 mt-1">{t.wk_switchHint}</p>
      </div>
      <Switch on={on} disabled={busy} onChange={change} title={t.wk_switchTitle} />
    </div>
  )
}
