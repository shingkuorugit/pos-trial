import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { DollarSign, ChevronDown, ChevronUp, FileText, Users } from 'lucide-react'
import ExportButton from '../components/ExportButton.jsx'
import SearchableSelect from '../components/SearchableSelect.jsx'
import * as XLSX from 'xlsx'
import { summarizePayroll, downloadPayrollSummary } from '../utils/payrollSummary.js'

function toDateStr(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

function getMondaySunday(offset = 0) {
  // Anchor to Toronto's current date so the week boundaries are correct in Eastern time
  const now = new Date(torontoToday() + 'T12:00:00')
  const day = now.getDay()
  const monday = new Date(now)
  monday.setDate(now.getDate() - ((day + 6) % 7) + offset * 7)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return [toDateStr(monday), toDateStr(sunday)]
}

function formatRangeLabel(from, to) {
  const f = new Date(from + 'T12:00:00')
  const t = new Date(to   + 'T12:00:00')
  const monthF = f.toLocaleString('default', { month: 'long' })
  const monthT = t.toLocaleString('default', { month: 'long' })
  if (f.getFullYear() === t.getFullYear() && f.getMonth() === t.getMonth()) {
    return `${monthF} ${f.getDate()}-${t.getDate()}`
  }
  return `${monthF} ${f.getDate()} – ${monthT} ${t.getDate()}`
}

function buildPayslipSheet(tech, slips, from, to) {
  const dayMap = {}
  slips.filter(s => !s.is_voided).forEach(slip => {
    const hasTech = slip.line_items?.some(li => li.techId === tech.id)
    const hasTip  = slip.tips?.some(t => t.techId === tech.id)
    if (!hasTech && !hasTip) return
    if (!dayMap[slip.date]) dayMap[slip.date] = { revenue: 0, cashTip: 0, cardTip: 0 }
    slip.line_items?.forEach(li => {
      if (li.techId === tech.id) dayMap[slip.date].revenue += (slip.commission_basis === 'after' ? li.commission_base : li.price) || 0
    })
    slip.tips?.forEach(t => {
      if (t.techId === tech.id) {
        dayMap[slip.date].cashTip += t.cash_tip || 0
        dayMap[slip.date].cardTip += t.card_tip || 0
      }
    })
  })

  const days = Object.keys(dayMap).sort()
  let totalRevenue = 0, totalCash = 0, totalCard = 0
  days.forEach(d => {
    totalRevenue += dayMap[d].revenue
    totalCash    += dayMap[d].cashTip
    totalCard    += dayMap[d].cardTip
  })

  const commPct    = tech.commission_pct || 0
  const commission = parseFloat((totalRevenue * commPct).toFixed(2))
  const rangeLabel = formatRangeLabel(from, to)

  const ws_data = [
    [tech.name, rangeLabel, '', ''],
    ['', 'Revenues', 'Cash Tips', 'Credit Tips'],
    ...days.map(d => {
      const day = new Date(d + 'T12:00:00').getDate()
      return [day, dayMap[d].revenue || '', dayMap[d].cashTip || '', dayMap[d].cardTip || '']
    }),
    ['Totals', parseFloat(totalRevenue.toFixed(2)), parseFloat(totalCash.toFixed(2)), parseFloat(totalCard.toFixed(2))],
    ['Commission Percent', `${(commPct * 100).toFixed(0)}%`, '', ''],
    ['Commission', commission, '', ''],
    ['Days Worked', days.length, '', ''],
  ]

  const ws = XLSX.utils.aoa_to_sheet(ws_data)
  ws['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 13 }]

  const bold = { font: { bold: true } }
  // Bold title row, header row, totals row, and summary rows
  ;['A1','B1','A2','B2','C2','D2'].forEach(c => { if (ws[c]) ws[c].s = bold })
  const totalsRow = 3 + days.length
  ;['A','B','C','D'].forEach(c => { if (ws[`${c}${totalsRow}`]) ws[`${c}${totalsRow}`].s = bold })

  return ws
}

export default function Payroll() {
  const { user } = useAuth()
  const { t } = useLanguage()
  const [weekOffset, setWeekOffset] = useState(0)
  const [weekStart, weekEnd] = getMondaySunday(weekOffset)

  const [run,        setRun]        = useState(null)
  const [loading,    setLoading]    = useState(true)
  const [expanded,   setExpanded]   = useState(null)
  const [breakdowns, setBreakdowns] = useState({})

  // Payslip state
  const [techs,           setTechs]           = useState([])
  const [payslipTech,     setPayslipTech]     = useState('')
  const [payslipFrom,     setPayslipFrom]     = useState(weekStart)
  const [payslipTo,       setPayslipTo]       = useState(weekEnd)
  const [payslipLoading,  setPayslipLoading]  = useState(false)

  useEffect(() => {
    // Archived techs stay listed (last payslip after they leave), active first
    db.getTechs().then(ts => setTechs([...ts.filter(t => t.is_active), ...ts.filter(t => !t.is_active)]))
  }, [])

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

  async function handleGeneratePayslip() {
    if (!payslipTech) return
    setPayslipLoading(true)
    const slips = await db.getSlipsByRange(payslipFrom, payslipTo)
    const tech  = techs.find(t => t.id === payslipTech)
    const ws    = buildPayslipSheet(tech, slips, payslipFrom, payslipTo)
    const wb    = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, tech.name.slice(0, 31))
    XLSX.writeFile(wb, `payslip_${tech.name}_${payslipFrom}_to_${payslipTo}.xlsx`)
    setPayslipLoading(false)
  }

  async function handleGenerateAllPayslips() {
    setPayslipLoading(true)
    const slips = await db.getSlipsByRange(payslipFrom, payslipTo)
    const wb    = XLSX.utils.book_new()
    const worked = id => slips.some(s => !s.is_voided && (s.line_items?.some(li => li.techId === id) || s.tips?.some(x => x.techId === id)))
    techs.filter(tech => tech.is_active || worked(tech.id)).forEach(tech => {
      const ws = buildPayslipSheet(tech, slips, payslipFrom, payslipTo)
      XLSX.utils.book_append_sheet(wb, ws, tech.name.slice(0, 31))
    })
    XLSX.writeFile(wb, `payslips_all_${payslipFrom}_to_${payslipTo}.xlsx`)
    setPayslipLoading(false)
  }

  // Third button: one printable page (landscape Letter) with every tech's totals for the dates chosen above.
  async function handleGenerateSummary() {
    setPayslipLoading(true)
    try {
      const slips = await db.getSlipsByRange(payslipFrom, payslipTo)
      const { rows, totals } = summarizePayroll(techs, slips)
      await downloadPayrollSummary({ from: payslipFrom, to: payslipTo, rangeLabel: formatRangeLabel(payslipFrom, payslipTo) + ', ' + payslipTo.slice(0, 4), generated: torontoToday(), rows, totals })
    } finally {
      setPayslipLoading(false)
    }
  }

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
          <h1 className="text-2xl font-bold text-gray-900">{t.payroll_title}</h1>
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
            {items.length ? t.payroll_regenerate : t.payroll_generate}
          </button>
          {items.length > 0 && (
            <ExportButton onExport={handleExport} />
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-400 text-sm">{t.loading}</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          {t.payroll_noPayroll}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="hidden md:grid grid-cols-7 text-xs font-semibold text-gray-500 uppercase px-5 py-3 bg-gray-50 border-b border-gray-100">
            <span>{t.payroll_tech}</span>
            <span className="text-right">{t.payroll_slips}</span>
            <span className="text-right">{t.payroll_revenue}</span>
            <span className="text-right">{t.payroll_commission}</span>
            <span className="text-right">{t.payroll_cashTips}</span>
            <span className="text-right">{t.payroll_cardTips}</span>
            <span className="text-right">{t.payroll_payout}</span>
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
                    <p className="text-xs font-semibold text-gray-500 uppercase mb-2">{t.payroll_slipBreakdown}</p>
                    {breakdown.length === 0 ? (
                      <p className="text-xs text-gray-400">{t.payroll_noDetail}</p>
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
            <span>{t.payroll_total}</span>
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
      {/* ── Payslips ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-6">
        <h2 className="font-semibold text-gray-800 mb-1 flex items-center gap-2">
          <FileText size={16} /> {t.payroll_payslipsTitle}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {t.payroll_payslipsHint} {t.payroll_summaryHint}
        </p>

        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.payroll_from}</label>
            <input
              type="date" value={payslipFrom}
              onChange={e => setPayslipFrom(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.payroll_to}</label>
            <input
              type="date" value={payslipTo}
              onChange={e => setPayslipTo(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.payroll_tech}</label>
            <SearchableSelect
              value={payslipTech}
              onChange={setPayslipTech}
              options={techs.map(x => ({ id: x.id, label: x.is_active ? x.name : `${x.name} (${t.ar_archived})` }))}
              placeholder="Select tech…"
            />
          </div>
          <ExportButton
            onExport={handleGeneratePayslip}
            label={t.payroll_generateSlip}
            icon={<FileText size={15} />}
            disabled={!payslipTech || payslipLoading}
            className="bg-pink-600 text-white border-pink-600 hover:bg-pink-700 hover:border-pink-700"
          />
          <ExportButton
            onExport={handleGenerateAllPayslips}
            label={t.payroll_generateAllSlips}
            icon={<Users size={15} />}
            disabled={techs.length === 0 || payslipLoading}
          />
          <ExportButton
            onExport={handleGenerateSummary}
            label={t.payroll_summarySheet}
            icon={<FileText size={15} />}
            disabled={techs.length === 0 || payslipLoading}
          />
        </div>
      </div>
    </div>
  )
}
