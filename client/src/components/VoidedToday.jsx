import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { db } from '../lib/db.js'
import { fmt } from '../utils/calculations.js'
import { fill } from '../utils/adminTranslations.js'
import { formatMinutes, utcToSalon } from '../utils/schedule.mjs'

/**
 * Daily Close: what was voided or cancelled that day at the walk-in checkout,
 * with the reason — so a cash void can't pass unnoticed. Shows nothing when empty.
 */
export default function VoidedToday({ t, date }) {
  const [rows, setRows] = useState([])
  useEffect(() => {
    let alive = true
    Promise.all([db.getSlipsByDate(date), db.getCheckoutCancellations(date)]).then(([slips, appts]) => {
      if (!alive) return
      const sales = slips.filter(s => s.is_voided).map(s => ({
        key: `s${s.id}`, kind: t.vd_sale, who: s.clientName || t.wk_walkIn, amount: fmt(s.total),
        extra: Number(s.payment_cash) > 0 ? fill(t.vd_cash, { amount: fmt(s.payment_cash) }) : '', why: s.void_reason, time: '',
      }))
      const services = appts.map(a => ({
        key: `a${a.id}`, kind: t.vd_service, who: a.customer_name || t.wk_walkIn, amount: fmt(a.total_price),
        extra: (a.items ?? []).map(i => i.service_name).join(', '), why: a.cancel_reason, time: formatMinutes(utcToSalon(a.cancelled_at).minutes),
      }))
      setRows([...sales, ...services])
    }).catch(() => { if (alive) setRows([]) })
    return () => { alive = false }
  }, [date, t])

  if (rows.length === 0) return null
  return (
    <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="flex items-center gap-2 font-semibold text-amber-900"><ShieldAlert size={16} /> {t.vd_title} ({rows.length})</h2>
      <p className="text-xs text-amber-800 mb-3">{t.vd_hint}</p>
      <ul className="flex flex-col gap-2 text-sm text-gray-800">
        {rows.map(r => (
          <li key={r.key} className="rounded-lg bg-white border border-amber-100 px-3 py-2">
            <span className="font-semibold">{r.kind}</span> · {r.who} · {r.amount}{r.time && ` · ${r.time}`}
            {r.extra && <span className="text-gray-500"> · {r.extra}</span>}
            <span className="block text-xs text-gray-500">{r.why || t.vd_noReason}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
