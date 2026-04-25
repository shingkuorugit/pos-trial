import { useState, useMemo, useRef, useEffect } from 'react'
import { db } from '../lib/db.js'
import { fmt } from '../utils/calculations.js'
import { Download, Search, ChevronDown } from 'lucide-react'
import * as XLSX from 'xlsx'

function localToday() {
  const d = new Date()
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

function getPresetRange(preset) {
  const today = localToday()
  const dow = new Date(today + 'T12:00:00').getDay()
  const daysToMon = dow === 0 ? -6 : -(dow - 1)
  const thisMonday = addDays(today, daysToMon)
  switch (preset) {
    case 'today':      return [today, today]
    case 'this_week':  return [thisMonday, today]
    case 'last_week':  return [addDays(thisMonday, -7), addDays(thisMonday, -1)]
    case 'this_month': return [`${today.slice(0, 7)}-01`, today]
    case 'last_month': {
      const d = new Date(today + 'T12:00:00')
      const last = new Date(d.getFullYear(), d.getMonth(), 0)
      const end = [last.getFullYear(), String(last.getMonth() + 1).padStart(2, '0'), String(last.getDate()).padStart(2, '0')].join('-')
      return [`${end.slice(0, 7)}-01`, end]
    }
    default: return [today, today]
  }
}

function MultiSelect({ label, options, selected, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])
  const display = selected.length === 0 ? 'All' : `${selected.length} selected`
  function toggle(id) {
    onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id])
  }
  return (
    <div ref={ref} className="relative">
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      <button type="button" onClick={() => setOpen(o => !o)}
        className="flex items-center justify-between gap-2 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white w-40 hover:border-gray-400">
        <span className={selected.length === 0 ? 'text-gray-400' : 'text-gray-800'}>{display}</span>
        <ChevronDown size={13} className="text-gray-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-30 w-52 max-h-56 overflow-y-auto">
          <button type="button" onClick={() => { onChange([]); setOpen(false) }}
            className="w-full text-left px-3 py-2 text-sm text-pink-600 font-medium hover:bg-pink-50 border-b border-gray-100">
            All (clear)
          </button>
          {options.map(opt => (
            <label key={opt.id} className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" checked={selected.includes(opt.id)} onChange={() => toggle(opt.id)} className="accent-pink-600 shrink-0" />
              <span className="truncate text-gray-700">{opt.name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

const PRESETS = [
  { key: 'today',      label: 'Today' },
  { key: 'this_week',  label: 'This Week' },
  { key: 'last_week',  label: 'Last Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'custom',     label: 'Custom' },
]

const PAYMENT_OPTIONS = [
  { key: 'all',       label: 'All Methods' },
  { key: 'cash',      label: 'Cash' },
  { key: 'credit',    label: 'Credit' },
  { key: 'debit',     label: 'Debit' },
  { key: 'gift_card', label: 'Gift Card' },
]

const COL_HEADERS = [
  'Date', 'Slip ID', 'Client', 'Service', 'Tech',
  'Price', 'Comm %', 'Commission',
  'Cash Tip', 'Card Tip', 'Discount',
  'Payment', 'Subtotal', 'Tax', 'Total',
]

export default function RawSlipReport() {
  const [techs,    setTechs]    = useState([])
  const [services, setServices] = useState([])
  const [allSlips, setAllSlips] = useState([])
  const [loading,  setLoading]  = useState(false)

  const [preset,           setPreset]           = useState('this_month')
  const [dateFrom,         setDateFrom]         = useState(() => getPresetRange('this_month')[0])
  const [dateTo,           setDateTo]           = useState(() => getPresetRange('this_month')[1])
  const [selectedTechs,    setSelectedTechs]    = useState([])
  const [selectedServices, setSelectedServices] = useState([])
  const [paymentMethod,    setPaymentMethod]    = useState('all')
  const [clientSearch,     setClientSearch]     = useState('')

  // Fetch techs and services once on mount
  useEffect(() => {
    Promise.all([db.getTechs(), db.getServices()]).then(([ts, svcs]) => {
      setTechs(ts.filter(t => t.is_active))
      setServices(svcs.filter(s => s.is_active))
    })
  }, [])

  // Fetch slips whenever date range changes
  useEffect(() => {
    setLoading(true)
    db.getSlipsByRange(dateFrom, dateTo).then(data => {
      setAllSlips(data)
      setLoading(false)
    })
  }, [dateFrom, dateTo])

  function applyPreset(key) {
    setPreset(key)
    if (key !== 'custom') {
      const [from, to] = getPresetRange(key)
      setDateFrom(from)
      setDateTo(to)
    }
  }

  const rows = useMemo(() => {
    const filtered = allSlips.filter(s => {
      if (s.is_voided) return false
      if (clientSearch.trim() && !(s.clientName || '').toLowerCase().includes(clientSearch.trim().toLowerCase())) return false
      if (paymentMethod !== 'all') {
        const paid = { cash: s.payment_cash, credit: s.payment_credit, debit: s.payment_debit, gift_card: s.payment_gift_card }
        if (!((paid[paymentMethod] || 0) > 0)) return false
      }
      return true
    })

    const result = []
    filtered.forEach(slip => {
      const tipMap = {}
      ;(slip.tips || []).forEach(t => { tipMap[t.techId] = t })

      const parts = []
      if ((slip.payment_cash      || 0) > 0) parts.push('Cash')
      if ((slip.payment_credit    || 0) > 0) parts.push('Credit')
      if ((slip.payment_debit     || 0) > 0) parts.push('Debit')
      if ((slip.payment_gift_card || 0) > 0) parts.push('Gift Card')
      const paymentStr = parts.join(' + ')

      let firstLine = true
      ;(slip.line_items || []).forEach(li => {
        const tip = tipMap[li.techId] || {}
        result.push({
          date:             slip.date,
          slipId:           slip.id,
          clientName:       slip.clientName || 'Walk-in',
          serviceName:      li.serviceName,
          serviceId:        li.serviceId,
          techName:         li.techName,
          techId:           li.techId,
          price:            li.price || 0,
          commissionPct:    li.techCommissionPct || 0,
          commissionAmount: li.commission_amount || 0,
          cashTip:          tip.cash_tip || 0,
          cardTip:          tip.card_tip || 0,
          // Slip-level fields only on the first line item to avoid double-counting
          isFirstLine:      firstLine,
          slipDiscount:     firstLine ? (slip.discount_amount || 0) : null,
          paymentMethods:   firstLine ? paymentStr : '',
          subtotal:         firstLine ? (slip.subtotal || 0) : null,
          tax:              firstLine ? (slip.tax_amount || 0) : null,
          total:            firstLine ? (slip.total || 0) : null,
        })
        firstLine = false
      })
    })

    return result.filter(row => {
      if (selectedTechs.length > 0    && !selectedTechs.includes(row.techId))       return false
      if (selectedServices.length > 0 && !selectedServices.includes(row.serviceId)) return false
      return true
    })
  }, [allSlips, clientSearch, paymentMethod, selectedTechs, selectedServices])

  const summary = useMemo(() => {
    const seenSlips = new Set()
    const seenTips  = new Set()
    let totalRevenue = 0, totalCommission = 0, totalCashTips = 0, totalCardTips = 0, totalDiscounts = 0
    rows.forEach(row => {
      totalRevenue    += row.price
      totalCommission += row.commissionAmount
      const tipKey = `${row.slipId}:${row.techId}`
      if (!seenTips.has(tipKey)) { seenTips.add(tipKey); totalCashTips += row.cashTip; totalCardTips += row.cardTip }
      if (!seenSlips.has(row.slipId)) { seenSlips.add(row.slipId); totalDiscounts += row.slipDiscount }
    })
    return {
      slipCount: seenSlips.size, lineCount: rows.length,
      totalRevenue:    parseFloat(totalRevenue.toFixed(2)),
      totalCommission: parseFloat(totalCommission.toFixed(2)),
      totalCashTips:   parseFloat(totalCashTips.toFixed(2)),
      totalCardTips:   parseFloat(totalCardTips.toFixed(2)),
      totalTips:       parseFloat((totalCashTips + totalCardTips).toFixed(2)),
      totalDiscounts:  parseFloat(totalDiscounts.toFixed(2)),
    }
  }, [rows])

  const byTechSummary = useMemo(() => {
    const map = {}
    const seenTips = {}
    rows.forEach(row => {
      if (!map[row.techId]) map[row.techId] = { name: row.techName, slipIds: new Set(), revenue: 0, commission: 0, cashTips: 0, cardTips: 0 }
      map[row.techId].revenue    += row.price
      map[row.techId].commission += row.commissionAmount
      map[row.techId].slipIds.add(row.slipId)
      if (!seenTips[row.techId]) seenTips[row.techId] = new Set()
      const tipKey = `${row.slipId}:${row.techId}`
      if (!seenTips[row.techId].has(tipKey)) {
        seenTips[row.techId].add(tipKey)
        map[row.techId].cashTips += row.cashTip
        map[row.techId].cardTips += row.cardTip
      }
    })
    return Object.values(map).sort((a, b) => a.name.localeCompare(b.name)).map(t => ({
      name: t.name, slipCount: t.slipIds.size,
      revenue:    parseFloat(t.revenue.toFixed(2)),
      commission: parseFloat(t.commission.toFixed(2)),
      tips:       parseFloat((t.cashTips + t.cardTips).toFixed(2)),
      payout:     parseFloat((t.commission + t.cashTips + t.cardTips).toFixed(2)),
    }))
  }, [rows])

  function handleExport() {
    if (rows.length === 0) return
    const headers = ['Date','Slip ID','Client Name','Service','Nail Tech','Service Price','Commission %','Commission Amt','Cash Tip','Card Tip','Discount Applied','Payment Method(s)','Subtotal','Tax','Total']
    const data = rows.map(r => [
      r.date, r.slipId, r.clientName, r.serviceName, r.techName,
      r.price, `${(r.commissionPct * 100).toFixed(0)}%`, r.commissionAmount,
      r.cashTip || '', r.cardTip || '',
      r.isFirstLine ? (r.slipDiscount || '') : '',
      r.paymentMethods,
      r.subtotal != null ? r.subtotal : '',
      r.tax      != null ? r.tax      : '',
      r.total    != null ? r.total    : '',
    ])
    data.push([])
    data.push([`${summary.slipCount} slips · ${summary.lineCount} lines`,'','','','',summary.totalRevenue,'',summary.totalCommission,summary.totalCashTips,summary.totalCardTips,summary.totalDiscounts > 0 ? -summary.totalDiscounts : '','','','',''])
    const ws1 = XLSX.utils.aoa_to_sheet([headers, ...data])
    ws1['!cols'] = [{wch:12},{wch:16},{wch:18},{wch:24},{wch:10},{wch:12},{wch:10},{wch:14},{wch:10},{wch:10},{wch:14},{wch:18},{wch:10},{wch:8},{wch:10}]
    const techHeaders = ['Tech Name','Slip Count','Total Service Revenue','Total Commission','Total Tips','Total Payout']
    const techData = byTechSummary.map(t => [t.name, t.slipCount, t.revenue, t.commission, t.tips, t.payout])
    if (byTechSummary.length > 0) {
      const totals = byTechSummary.reduce((acc, t) => ({ sc: acc.sc + t.slipCount, rev: acc.rev + t.revenue, comm: acc.comm + t.commission, tips: acc.tips + t.tips, pay: acc.pay + t.payout }), { sc:0, rev:0, comm:0, tips:0, pay:0 })
      techData.push([])
      techData.push(['TOTAL', totals.sc, parseFloat(totals.rev.toFixed(2)), parseFloat(totals.comm.toFixed(2)), parseFloat(totals.tips.toFixed(2)), parseFloat(totals.pay.toFixed(2))])
    }
    const ws2 = XLSX.utils.aoa_to_sheet([techHeaders, ...techData])
    ws2['!cols'] = [{wch:14},{wch:11},{wch:22},{wch:17},{wch:12},{wch:14}]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws1, 'Raw Slip Report')
    XLSX.utils.book_append_sheet(wb, ws2, 'By Tech Summary')
    XLSX.writeFile(wb, `slips_report_${dateFrom}_to_${dateTo}.xlsx`)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Slip Report</h1>
          <p className="text-sm text-gray-500 mt-0.5">One row per service line item</p>
        </div>
        <button onClick={handleExport} disabled={rows.length === 0}
          className="flex items-center gap-2 border border-gray-300 text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed">
          <Download size={16} /> Export to Excel
        </button>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
        <div className="flex flex-wrap gap-2 mb-4">
          {PRESETS.map(p => (
            <button key={p.key} onClick={() => applyPreset(p.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${preset === p.key ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">From</label>
            <input type="date" value={dateFrom}
              onChange={e => { setDateFrom(e.target.value); setPreset('custom') }}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">To</label>
            <input type="date" value={dateTo}
              onChange={e => { setDateTo(e.target.value); setPreset('custom') }}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <MultiSelect label="Nail Tech"  options={techs.map(t => ({ id: t.id, name: t.name }))}    selected={selectedTechs}    onChange={setSelectedTechs} />
          <MultiSelect label="Service"    options={services.map(s => ({ id: s.id, name: s.name }))} selected={selectedServices} onChange={setSelectedServices} />
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Payment Method</label>
            <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500">
              {PAYMENT_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-44">
            <label className="block text-xs font-medium text-gray-600 mb-1">Client Name</label>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input type="text" value={clientSearch} onChange={e => setClientSearch(e.target.value)}
                placeholder="Search client…"
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
            </div>
          </div>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
          {[
            ['Slips',      summary.slipCount],
            ['Revenue',    fmt(summary.totalRevenue)],
            ['Commission', fmt(summary.totalCommission)],
            ['Tips',       fmt(summary.totalTips)],
            ['Discounts',  summary.totalDiscounts > 0 ? `-${fmt(summary.totalDiscounts)}` : '$0.00'],
          ].map(([label, val]) => (
            <div key={label} className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-xs text-gray-500 mb-1">{label}</p>
              <p className="text-lg font-bold text-gray-900">{val}</p>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <p className="text-center py-12 text-gray-400 text-sm">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-center py-12 text-gray-400 text-sm">No results for the selected filters</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs whitespace-nowrap">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {COL_HEADERS.map(col => (
                    <th key={col} className="px-3 py-2.5 text-left font-semibold text-gray-500 uppercase tracking-wide">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row, i) => (
                  <tr key={`${row.slipId}-${i}`} className="hover:bg-gray-50">
                    <td className="px-3 py-2 text-gray-600">{row.date}</td>
                    <td className="px-3 py-2 text-gray-400 font-mono text-xs">{row.slipId.slice(0, 8)}…</td>
                    <td className="px-3 py-2 text-gray-800 font-medium">{row.clientName}</td>
                    <td className="px-3 py-2 text-gray-700">{row.serviceName}</td>
                    <td className="px-3 py-2 text-gray-700">{row.techName}</td>
                    <td className="px-3 py-2 text-gray-800 text-right">{fmt(row.price)}</td>
                    <td className="px-3 py-2 text-gray-500 text-right">{(row.commissionPct * 100).toFixed(0)}%</td>
                    <td className="px-3 py-2 text-gray-800 text-right">{fmt(row.commissionAmount)}</td>
                    <td className="px-3 py-2 text-right">{row.cashTip > 0 ? <span className="text-gray-800">{fmt(row.cashTip)}</span> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-3 py-2 text-right">{row.cardTip > 0 ? <span className="text-gray-800">{fmt(row.cardTip)}</span> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-3 py-2 text-right">
                      {row.isFirstLine
                        ? (row.slipDiscount > 0 ? <span className="text-green-700">-{fmt(row.slipDiscount)}</span> : <span className="text-gray-300">—</span>)
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-gray-600">{row.paymentMethods}</td>
                    <td className="px-3 py-2 text-gray-700 text-right">{row.subtotal != null ? fmt(row.subtotal) : <span className="text-gray-300">—</span>}</td>
                    <td className="px-3 py-2 text-gray-500 text-right">{row.tax != null ? fmt(row.tax) : <span className="text-gray-300">—</span>}</td>
                    <td className="px-3 py-2 text-gray-900 font-semibold text-right">{row.total != null ? fmt(row.total) : <span className="text-gray-300">—</span>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 border-t-2 border-gray-200 text-xs font-semibold">
                  <td className="px-3 py-2.5 text-gray-700" colSpan={2}>{summary.slipCount} slips · {summary.lineCount} lines</td>
                  <td colSpan={3} />
                  <td className="px-3 py-2.5 text-right text-gray-900">{fmt(summary.totalRevenue)}</td>
                  <td />
                  <td className="px-3 py-2.5 text-right text-gray-900">{fmt(summary.totalCommission)}</td>
                  <td className="px-3 py-2.5 text-right text-gray-900">{summary.totalCashTips > 0 ? fmt(summary.totalCashTips) : '—'}</td>
                  <td className="px-3 py-2.5 text-right text-gray-900">{summary.totalCardTips > 0 ? fmt(summary.totalCardTips) : '—'}</td>
                  <td className="px-3 py-2.5 text-right text-green-700">{summary.totalDiscounts > 0 ? `-${fmt(summary.totalDiscounts)}` : '—'}</td>
                  <td colSpan={4} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
