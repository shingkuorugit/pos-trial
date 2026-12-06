import { useEffect, useMemo, useState } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt } from '../utils/calculations.js'
import { staffReview } from '../utils/staffReview.mjs'

/** Activity page, owner only, optional (Admin → Security): sales, discounts and cash balance per login. */
export default function StaffMoneyReview({ from, to }) {
  const { t } = useLanguage()
  const [data, setData] = useState(null)
  const key = `${from}|${to}`

  useEffect(() => {
    let alive = true
    Promise.all([db.getSlipsByRange(from, to), db.getAllCloses(), db.getServices(), db.getUserNames()])
      .then(([slips, closes, services, names]) => {
        if (alive) setData({ key, rows: staffReview({ slips, closes: closes.filter(c => c.date >= from && c.date <= to), names, services }) })
      })
      .catch(() => { if (alive) setData({ key, rows: [] }) })
    return () => { alive = false }
  }, [from, to, key])

  const rows = useMemo(() => (data && data.key === key ? data.rows : null), [data, key])
  if (!rows) return null
  if (rows.length === 0) return null
  const pct = n => `${(n * 100).toFixed(n > 0 && n < 0.1 ? 1 : 0)}%`

  return (
    <div className="bg-white rounded-xl border border-gray-200 mb-5 overflow-x-auto">
      <p className="px-4 pt-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.sr_title}</p>
      <p className="px-4 pb-2 text-xs text-gray-400">{t.sr_hint}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500 border-y border-gray-100">
            <th className="px-4 py-2 font-medium">{t.sr_staff}</th>
            <th className="px-2 py-2 font-medium text-right">{t.sr_slips}</th>
            <th className="px-2 py-2 font-medium text-right">{t.sr_sales}</th>
            <th className="px-2 py-2 font-medium text-right">{t.sr_discounts}</th>
            <th className="px-2 py-2 font-medium text-right">{t.sr_biggest}</th>
            <th className="px-2 py-2 font-medium text-right">{t.sr_belowMenu}</th>
            <th className="px-4 py-2 font-medium text-right">{t.sr_closes}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.userId ?? 'unknown'} className="border-b border-gray-50 last:border-0 align-top">
              <td className="px-4 py-2 font-medium text-gray-800">{r.name}</td>
              <td className="px-2 py-2 text-right text-gray-700">{r.slips}</td>
              <td className="px-2 py-2 text-right text-gray-700">{fmt(r.subtotal - r.discountTotal)}</td>
              <td className="px-2 py-2 text-right text-gray-700">
                {r.discountCount ? <>{fmt(r.discountTotal)}<span className="block text-xs text-gray-400">{r.discountCount} · {pct(r.discountPct)}</span></> : '—'}
              </td>
              <td className="px-2 py-2 text-right text-gray-700">
                {r.biggest ? <>{fmt(r.biggest.amount)}{r.biggest.reason && <span className="block text-xs text-gray-400 max-w-[8rem] truncate ml-auto">{r.biggest.reason}</span>}</> : '—'}
              </td>
              <td className="px-2 py-2 text-right text-gray-700">
                {r.belowMenuLines ? <>{r.belowMenuLines}<span className="block text-xs text-gray-400">−{fmt(r.belowMenuAmount)}</span></> : '—'}
              </td>
              <td className="px-4 py-2 text-right text-gray-700">
                {r.closes ? <>{r.closes}<span className={`block text-xs ${r.closeVarianceAbs > 0 ? 'text-red-600' : 'text-gray-400'}`}>{r.closeVarianceAbs > 0 ? `±${fmt(r.closeVarianceAbs)}` : t.sr_balanced}</span></> : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
