import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, Loader2, AlertTriangle } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { utcToSalon, formatDateLabel, fromMinutes, formatTime } from '../utils/schedule.mjs'

/**
 * Confirm marking a tech inactive. Shown to the owner as "inactive" (is_active
 * false internally): hidden from the calendar, slip form, booking and
 * schedules; slips/payroll/reports are kept. Blocked while the tech still has
 * upcoming bookings (they'd vanish from the calendar).
 */
export default function ArchiveTechDialog({ tech, onClose, onDone }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const [upcoming, setUpcoming] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    db.getTechUpcomingItems(tech.id).then(setUpcoming).catch(err => setError(err.message))
  }, [tech.id])

  async function markInactive() {
    setSaving(true); setError('')
    try {
      await db.setTechArchived(tech.id, true)
      onDone()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const blocked = upcoming?.length > 0
  const firstDate = blocked ? utcToSalon(upcoming[0].start_at).date : null

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Archive size={18} className="text-gray-500" /> {fill(t.ar_title, { name: tech.name })}
        </h2>
        <p className="text-sm text-gray-600 mt-2">{fill(t.ar_body, { name: tech.name })}</p>

        {upcoming === null && !error && (
          <p className="text-sm text-gray-400 mt-4 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {t.ar_checking}</p>
        )}

        {blocked && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
              {fill(t.ar_blocked, { name: tech.name, n: upcoming.length >= 50 ? '50+' : upcoming.length })}
            </p>
            <ul className="mt-2 space-y-0.5 max-h-40 overflow-y-auto">
              {upcoming.slice(0, 10).map((it, i) => {
                const s = utcToSalon(it.start_at)
                return (
                  <li key={i}>
                    {formatDateLabel(s.date)} · {formatTime(fromMinutes(s.minutes))} · {it.appointments?.customer_name || '—'} · {it.service_name}
                  </li>
                )
              })}
              {upcoming.length > 10 && <li>…</li>}
            </ul>
            <button onClick={() => navigate(`/calendar?date=${firstDate}`)}
              className="mt-3 rounded-lg bg-amber-500 text-white px-3 py-1.5 text-sm font-medium hover:bg-amber-600">
              {t.ar_openCal}
            </button>
          </div>
        )}

        {upcoming && !blocked && tech.user_id && (
          <p className="mt-4 text-sm text-gray-600 rounded-lg bg-gray-50 border border-gray-200 p-3">{fill(t.ar_login, { name: tech.name })}</p>
        )}

        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.ad_cancel}</button>
          <button onClick={markInactive} disabled={upcoming === null || blocked || saving}
            className="flex-1 flex items-center justify-center gap-1.5 bg-gray-800 text-white rounded-lg py-2 text-sm font-medium hover:bg-gray-900 disabled:opacity-40">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />} {t.ar_archive}
          </button>
        </div>
      </div>
    </div>
  )
}
