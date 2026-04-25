import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { fmt } from '../utils/calculations.js'
import { DollarSign, ChevronDown, ChevronUp, Download } from 'lucide-react'
import * as XLSX from 'xlsx'

function getMondaySunday(offset = 0) {
  const now = new Date()
  const day = now.getDay()
  const monday = new Date(now)
  monday.setDate(now.getDate() - ((day + 6) % 7) + offset * 7)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return [monday.toISOString().split('T')[0], sunday.toISOString().split('T')[0]]
}

export default function Payroll() {
  const { user } = useAuth()
  const [weekOffset, setWeekOffset] = useState(0)
  const [weekStart, weekEnd] = getMondaySunday(weekOffset)

  const [run,        setRun]        = useState(null)
  const [loading,    setLoading]    = useState(true)
  const [expanded,   setExpanded]   = useState(null)
  const [breakdowns, setBreakdowns] = useState({})

  useEffect(() => {
    setLoading(true)
    setExpanded(null)
    setBreakdowns({})
    db.getPayrollRun(weekStart).then(data => {
      setRun(data)
      setLoading(false)
    })
  }, [weekStart])

  function changeWeek(delta) {
    setWeekOffset(o => o + delta)
  }

  async function handleGenerate() {
    const updated = await db.generatePayroll(weekStart, weekEnd, user.id)
    setRun(updated)
    setBreakdowns({})
    setExpanded(null)
  }

  async function loadBreakdown(techId) {
    if (breakdowns[techId]) return
    const slips = await db.getSlipsByRange(weekStart, weekEnd)
    const rows = slips
      .filter(s => !s.is_voided && s.line_items?.some(li => li.techId === techId))
      .flatMap(slip =>
        (slip.line_items || [])
          .filter(li => li.techId === techId)
          .map(li => ({
            date:       slip.date,
            client:     slip.clientName,
            service:    li.serviceName,
            price:      li.commission_base,
            commission: li.commission_amount,
          }))
      )
    setBreakdowns(prev => ({ ...prev, [techId]: rows }))
  }

  const items = run?.line_items ?? []
  const totals = items.reduce((acc, r) => ({
    revenue:    acc.revenue    + (r.total_revenue    ?? 0),
    commission: acc.commission + r.total_commission,
    cash_tips:  acc.cash_tips  + r.total_tips_cash,
    card_tips:  acc.card_tips  + r.total_tips_card,
    payout:     acc.payout     + r.total_payout,
    slips:      acc.slips      + r.slip_count,
  }), { revenue: 0, commission: 0, cash_tips: 0, card_tips: 0, payout: 0, slips: 0 })

  function handleExport() {
    if (!run) return
    const headers = ['Tech', 'Slips', 'Revenue', 'Commission', 'Cash Tips', 'Card Tips', 'Total Payout']
    const dataRows = run.line_items.map(li => [
      li.techName, li.slip_count,
      li.total_revenue ?? 0, li.total_commission,
      li.total_tips_cash, li.total_tips_card, li.total_payout,
    ])
    const totalRow = ['TOTAL', totals.slips, totals.revenue, totals.commission, totals.cash_tips, totals.card_tips, totals.payout]

    const ws_data = [
      [`Payroll — ${weekStart} to ${weekEnd}`],
      [],
      headers,
      ...dataRows,
      [],
      totalRow,
    ]

    const ws = XLSX.utils.aoa_to_sheet(ws_data)
    ws['!cols'] = [{ wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 13 }, { wch: 11 }, { wch: 11 }, { wch: 14 }]

    const bold = { font: { bold: true } }
    if (ws['A1']) ws['A1'].s = { font: { bold: true, sz: 12 } }
    ;['A','B','C','D','E','F','G'].forEach(c => { if (ws[`${c}3`]) ws[`${c}3`].s = bold })
    const totalSheetRow = 3 + dataRows.length + 2
    ;['A','B','C','D','E','F','G'].forEach(c => {
      if (ws[`${c}${totalSheetRow}`]) ws[`${c}${totalSheetRow}`].s = bold
    })

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Payroll')
    XLSX.writeFile(wb, `payroll_week_${weekStart}.xlsx`)
  }

  return (
    <div>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Payroll</h1>
          <div className="flex items-center gap-2 mt-1">
            <button onClick={() => changeWeek(-1)} className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none">&lsaquo;</button>
            <span className="text-sm text-gray-600 font-medium">{weekStart} – {weekEnd}</span>
            <button onClick={() => changeWeek(1)} disabled={weekOffset >= 0} className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none disabled:opacity-30">&rsaquo;</button>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleGenerate}
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700"
          >
            <DollarSign size={16} />
            {items.length ? 'Regenerate' : 'Generate Payroll'}
          </button>
          {items.length > 0 && (
            <button
              onClick={handleExport}
              className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
            >
              <Download size={16} /> Export to Excel
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-400 text-sm">Loading…</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          No payroll generated for this week yet. Click Generate to calculate.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="hidden md:grid grid-cols-7 text-xs font-semibold text-gray-500 uppercase px-5 py-3 bg-gray-50 border-b border-gray-100">
            <span>Tech</span>
            <span className="text-right">Slips</span>
            <span className="text-right">Revenue</span>
            <span className="text-right">Commission</span>
            <span className="text-right">Cash Tips</span>
            <span className="text-right">Card Tips</span>
            <span className="text-right">Total Payout</span>
          </div>

          {items.map(row => {
            const isExp = expanded === row.techId
            const breakdown = breakdowns[row.techId] ?? []
            return (
              <div key={row.techId}>
                <button
                  className="w-full grid grid-cols-2 md:grid-cols-7 items-center px-5 py-4 border-b border-gray-100 hover:bg-gray-50 text-left"
                  onClick={() => {
                    const next = isExp ? null : row.techId
                    setExpanded(next)
                    if (next) loadBreakdown(next)
                  }}
                >
                  <span className="font-medium text-gray-900 flex items-center gap-1.5">
                    {isExp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    {row.techName}
                  </span>
                  <span className="text-sm font-semibold text-pink-700 text-right md:hidden">{fmt(row.total_payout)}</span>
                  <span className="hidden md:block text-sm text-right text-gray-600">{row.slip_count}</span>
                  <span className="hidden md:block text-sm text-right text-gray-600">{fmt(row.total_revenue ?? 0)}</span>
                  <span className="hidden md:block text-sm text-right text-gray-600">{fmt(row.total_commission)}</span>
                  <span className="hidden md:block text-sm text-right text-gray-600">{fmt(row.total_tips_cash)}</span>
                  <span className="hidden md:block text-sm text-right text-gray-600">{fmt(row.total_tips_card)}</span>
                  <span className="hidden md:block text-sm text-right font-semibold text-pink-700">{fmt(row.total_payout)}</span>
                </button>

                {isExp && (
                  <div className="bg-pink-50 px-5 py-3 border-b border-gray-100">
                    <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Slip Breakdown</p>
                    {breakdown.length === 0 ? (
                      <p className="text-xs text-gray-400">No slip detail for this period</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {breakdown.map((b, i) => (
                          <div key={i} className="flex justify-between text-xs text-gray-600">
                            <span>{b.date} · {b.client} · {b.service}</span>
                            <span className="shrink-0 ml-4">{fmt(b.price)} → {fmt(b.commission)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          <div className="grid grid-cols-2 md:grid-cols-7 px-5 py-4 bg-gray-50 font-bold text-sm border-t border-gray-200">
            <span>TOTAL</span>
            <span className="text-right md:hidden text-pink-700">{fmt(totals.payout)}</span>
            <span className="hidden md:block text-right">{totals.slips}</span>
            <span className="hidden md:block text-right">{fmt(totals.revenue)}</span>
            <span className="hidden md:block text-right">{fmt(totals.commission)}</span>
            <span className="hidden md:block text-right">{fmt(totals.cash_tips)}</span>
            <span className="hidden md:block text-right">{fmt(totals.card_tips)}</span>
            <span className="hidden md:block text-right text-pink-700">{fmt(totals.payout)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
