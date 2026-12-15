import { useEffect, useState } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { toast } from './Toast.jsx'
import { DC } from '../utils/dailyCloseStrings.js'
import { cleanCashMode } from '../utils/dailyCloseCalc.mjs'

/** Admin → Checkout & payments → Payments: does the closer count the envelope (float stays) or the whole drawer? Saves at once. */
export default function CloseCashModeCard() {
  const { lang } = useLanguage()
  const d = DC[lang]
  const [mode, setMode] = useState(null)
  useEffect(() => { db.getSettings().then(s => setMode(cleanCashMode(s?.close_cash_mode))).catch(() => setMode('envelope')) }, [])
  if (!mode) return null
  async function pick(m) {
    try { await db.updateSettings({ close_cash_mode: m }); setMode(m); toast('Saved') } catch (e) { toast(e.message || String(e), 'error') }
  }
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
      <h2 className="font-semibold text-gray-900">{d.modeTitle}</h2>
      <p className="text-sm text-gray-500 mt-1 mb-3">{d.modeHint}</p>
      <div className="flex flex-col gap-2">
        {['envelope', 'drawer'].map(m => (
          <button key={m} type="button" onClick={() => pick(m)}
            className={`text-left px-4 py-3 rounded-lg border text-sm ${mode === m ? 'border-pink-600 bg-pink-50 text-pink-700 font-medium' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
            {m === 'envelope' ? d.modeEnvelope : d.modeDrawer}
          </button>
        ))}
      </div>
    </div>
  )
}
