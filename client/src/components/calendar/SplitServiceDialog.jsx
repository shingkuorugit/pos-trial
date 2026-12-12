import { useEffect, useState } from 'react'
import { X, Users } from 'lucide-react'
import { db } from '../../lib/db.js'
import { formatMinutes } from '../../utils/schedule.mjs'
import { worthOffering } from '../../utils/splitServices.mjs'
import { useLanguage } from '../../context/LanguageContext'

/**
 * Split service: give part of a visit to another free tech so the client finishes sooner.
 * `offer` = shown automatically at check-in (only when it really saves time, never splits without a yes);
 * otherwise opened by hand from the calendar. Never splits on its own: staff ask the client, then confirm.
 */
export default function SplitServiceDialog({ apptId, guestIndex = 0, offer = false, onClose, onDone }) {
  const { t } = useLanguage()
  const [data, setData] = useState(undefined)          // undefined = loading, null = nothing to offer
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    db.getSplitPlan(apptId, { guestIndex, allowFixed: !offer })
      .then(r => { if (live) setData(r) })
      .catch(e => { if (live) { setErr(e.message); setData(null) } })
    return () => { live = false }
  }, [apptId, guestIndex, offer])

  // check-in offer: stay out of the way unless it saves at least the minimum
  useEffect(() => { if (offer && data !== undefined && !worthOffering(data?.plan) && !err) onClose?.() }, [offer, data, err, onClose])

  async function confirm() {
    const prefers = data.plan.moved.filter(p => p.preferred)
    if (prefers.length) {
      const names = [...new Set(prefers.map(p => data.techName[data.units.find(u => u.key === p.key)?.techId] ?? ''))].join(', ')
      if (!window.confirm(t.cal_spPrefers.replace('{tech}', names))) return
    }
    setBusy(true); setErr('')
    try { await db.applySplit(apptId, data); onDone?.() } catch (e) { setErr(e.message); setBusy(false) }
  }

  if (offer && !data) return null
  const plan = data?.plan
  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl flex flex-col gap-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <Users size={22} className="text-pink-600 mt-0.5" />
          <h3 className="flex-1 text-lg font-bold text-gray-900">{t.cal_spTitle}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t.cal_close} className="text-gray-500 hover:text-gray-800"><X size={20} /></button>
        </div>
        {data === undefined && <p className="text-sm text-gray-500">{t.cal_spLoading}</p>}
        {data === null && !offer && <p className="text-sm text-gray-600">{err || t.cal_spNone}</p>}
        {plan && (
          <>
            <p className="text-sm text-gray-700">
              {t.cal_spIntro.replace('{end}', formatMinutes(plan.end)).replace('{old}', formatMinutes(plan.baselineEnd)).replace('{mins}', plan.saved)}
            </p>
            <ul className="flex flex-col gap-2">
              {plan.placements.map(p => (
                <li key={p.key} className={`rounded-lg border px-3 py-2 text-sm ${p.moved ? 'border-pink-300 bg-pink-50 text-gray-900' : 'border-gray-200 text-gray-700'}`}>
                  {(p.moved ? t.cal_spMove : t.cal_spStay)
                    .replace('{tech}', data.techName[p.techId] ?? '')
                    .replace('{service}', data.serviceName[p.itemIds[0]] ?? '')
                    .replace('{from}', formatMinutes(p.start)).replace('{to}', formatMinutes(p.end))}
                </li>
              ))}
            </ul>
            {data.addonsSplit && <p className="text-xs rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">{t.cal_spAddonNote}</p>}
            <p className="text-xs text-gray-500">{t.cal_spAsk}</p>
            {err && <p className="text-sm text-red-600">{err}</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={onClose} disabled={busy} className="px-4 py-2 rounded-lg border border-gray-300 text-sm text-gray-700">{t.cal_spNo}</button>
              <button type="button" onClick={confirm} disabled={busy} className="px-4 py-2 rounded-lg bg-pink-600 text-white text-sm font-semibold disabled:opacity-50">{t.cal_spConfirm}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
