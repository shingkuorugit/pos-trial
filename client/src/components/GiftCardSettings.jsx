import { useEffect, useState } from 'react'
import { Gift } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import Switch from './Switch.jsx'
import { toast } from './Toast.jsx'
import { isGiftCardsOn, notifyGiftCardsChanged } from '../hooks/useGiftCards.js'

/** Admin → Checkout & payments → Payments: gift cards on/off and the number length (7 or 8 digits). Both save at once. */
export default function GiftCardSettings() {
  const { t } = useLanguage()
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { db.getSettings().then(x => setS({ on: isGiftCardsOn(x), digits: String(x?.gift_card_digits) === '7' ? '7' : '8' })).catch(() => setS({ on: false, digits: '8' })) }, [])
  if (!s) return null

  async function save(patch, values) {
    setBusy(true)
    try {
      await db.updateSettings(values)
      setS(v => ({ ...v, ...patch }))
      notifyGiftCardsChanged()
      toast(t.saved ?? 'Saved')
    } catch (e) { toast(e.message || String(e), 'error') }
    setBusy(false)
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
      <div className="flex items-start gap-4">
        <Gift size={20} className="text-pink-600 mt-0.5 shrink-0" />
        <div className="flex-1">
          <h2 className="font-semibold text-gray-900">{t.gc_setTitle}</h2>
          <p className="text-sm text-gray-500 mt-1">{t.gc_setHint}</p>
        </div>
        <Switch on={s.on} disabled={busy} onChange={next => save({ on: next }, { gift_cards_enabled: next ? 'true' : 'false' })} title={t.gc_setSwitch} />
      </div>
      {s.on && (
        <div className="mt-4 pl-9">
          <p className="text-sm font-medium text-gray-700 mb-1.5">{t.gc_setDigits}</p>
          <div className="flex gap-2">
            {['7', '8'].map(d => (
              <button key={d} type="button" disabled={busy} onClick={() => save({ digits: d }, { gift_card_digits: d })}
                className={`px-4 py-2 rounded-lg border text-sm font-medium ${s.digits === d ? 'border-pink-600 bg-pink-50 text-pink-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
                {d === '7' ? t.gc_set7 : t.gc_set8}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-2">{t.gc_setDigitsHint}</p>
        </div>
      )}
    </div>
  )
}
