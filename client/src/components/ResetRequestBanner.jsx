import { useState, useEffect } from 'react'
import { AlertTriangle, Loader2, Check, X } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'

/**
 * Owner-only banner on Admin → Settings. Shows a reset that IT armed in the
 * Supabase SQL editor (migration 034). Nothing is deleted until the owner types
 * this salon's name and accepts. If this salon shows no banner, no reset was
 * armed here — a sign IT may have armed the wrong salon.
 */
export default function ResetRequestBanner({ salonName = '' }) {
  const { t } = useLanguage()
  const [req, setReq] = useState(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => { db.getPendingReset().then(setReq).catch(() => {}) }, [])

  if (done) {
    return (
      <div className="rounded-xl border border-green-300 bg-green-50 p-4 mb-6 text-sm text-green-800 flex items-center gap-2">
        <Check size={18} className="text-green-600 shrink-0" /> {t.reset_done}
      </div>
    )
  }
  if (!req) return null

  const nameOk = salonName && typed.trim().toLowerCase() === salonName.trim().toLowerCase()

  async function accept() {
    setBusy(true); setError('')
    try {
      await db.runApprovedReset()
      setDone(true); setReq(null)
      setTimeout(() => window.location.reload(), 1500)
    } catch (err) { setError(err.message); setBusy(false) }
  }
  async function reject() {
    setBusy(true); setError('')
    try { await db.rejectReset(); setReq(null) }
    catch (err) { setError(err.message); setBusy(false) }
  }

  return (
    <div className="rounded-xl border-2 border-red-400 bg-red-50 p-5 mb-6 text-sm text-red-900">
      <div className="flex items-start gap-2">
        <AlertTriangle size={20} className="text-red-500 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-base">{t.reset_title}</p>
          <p className="mt-1">{t.reset_body}</p>
          {req.note && <p className="mt-1 italic">“{req.note}”</p>}
          <p className="mt-2 font-semibold">{t.reset_keeps}</p>

          <label className="block mt-4 font-medium">{t.reset_typeName}</label>
          <input
            value={typed}
            onChange={e => setTyped(e.target.value)}
            placeholder={salonName}
            className="mt-1 w-full border border-red-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-red-500"
          />

          {error && <p className="text-red-700 mt-3 font-medium">{error}</p>}

          <div className="flex flex-wrap gap-2 mt-4">
            <button onClick={accept} disabled={!nameOk || busy}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 text-white px-4 py-2 font-semibold hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <AlertTriangle size={15} />} {t.reset_accept}
            </button>
            <button onClick={reject} disabled={busy}
              className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-white text-red-700 px-4 py-2 font-medium hover:bg-red-100 disabled:opacity-40">
              <X size={15} /> {t.reset_reject}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
