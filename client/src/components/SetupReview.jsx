import { useState } from 'react'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { db } from '../lib/db.js'

import { useSetupReview, notifySetupReviewChanged } from '../hooks/useSetupReview.js'

export function ReviewMark({ className = '' }) {
  return (
    <AlertTriangle size={14} className={`text-amber-500 shrink-0 ${className}`} aria-label="Needs checking" />
  )
}

/** Yellow box at the top of a page listing what the import filled in. */
export function SetupReviewBanner({ area }) {
  const review = useSetupReview()
  const items = review[area] ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!items.length) return null

  async function done() {
    setBusy(true); setError('')
    try {
      await db.clearSetupReview(area)
      notifySetupReviewChanged()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 mb-4 text-sm text-amber-900">
      <div className="flex items-start gap-2">
        <AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold">Filled in from the Fresha import — please check</p>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">
            {items.map((x, i) => <li key={i}>{x}</li>)}
          </ul>
          {error && <p className="text-red-700 mt-2">{error}</p>}
        </div>
      </div>
      <div className="flex justify-end mt-3">
        <button onClick={done} disabled={busy}
          className="flex items-center gap-1.5 rounded-lg bg-amber-500 text-white px-3 py-1.5 text-sm font-medium hover:bg-amber-600 disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Mark as checked
        </button>
      </div>
    </div>
  )
}
