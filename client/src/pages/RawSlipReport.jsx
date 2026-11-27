import { useState, useMemo, useRef, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { Search, ChevronDown, Upload, X } from 'lucide-react'
import ExportButton from '../components/ExportButton.jsx'
import { ReportTabs } from '../components/SectionTabs.jsx'
import * as XLSX from 'xlsx'

function parseExcelDate(val) {
  if (val == null || val === '') return null
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim()
  if (val instanceof Date) {
    const y = val.getUTCFullYear()
    const m = String(val.getUTCMonth() + 1).padStart(2, '0')
    const d = String(val.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof val === 'number') {
    // Excel serial → UTC date (Excel epoch is 1900-01-01, offset 25569 days to Unix epoch)
    const d = new Date((val - 25569) * 86400 * 1000)
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, '0')
    const day = String(d.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
  const d = new Date(String(val))
  if (!isNaN(d.getTime())) {
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
  }
  return null
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

function getPresetRange(preset) {
  const today = torontoToday()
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
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])
  const display = selected.length === 0 ? t.rawReport_all : `${selected.length} selected`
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
            {t.rawReport_allClear}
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
  { key: 'today',      labelKey: 'rawReport_today' },
  { key: 'this_week',  labelKey: 'rawReport_thisWeek' },
  { key: 'last_week',  labelKey: 'rawReport_lastWeek' },
  { key: 'this_month', labelKey: 'rawReport_thisMonth' },
  { key: 'last_month', labelKey: 'rawReport_lastMonth' },
  { key: 'custom',     labelKey: 'rawReport_custom' },
]

const PAYMENT_OPTIONS = [
  { key: 'all',       labelKey: 'rawReport_allMethods' },
  { key: 'cash',      labelKey: 'rawReport_cash' },
  { key: 'credit',    labelKey: 'rawReport_credit' },
  { key: 'debit',     labelKey: 'rawReport_debit' },
  { key: 'gift_card', labelKey: 'rawReport_giftCard' },
]

export default function RawSlipReport() {
  const { t } = useLanguage()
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
  const [correctionStatus,  setCorrectionStatus]  = useState(null)
  const [correctionLoading, setCorrectionLoading] = useState(false)
  const correctionFileRef = useRef(null)

  // Fetch techs and services once on mount
  useEffect(() => {
    Promise.all([db.getTechs(), db.getServices()]).then(([ts, svcs]) => {
      setTechs(ts.filter(tc => tc.is_active))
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
      ;(slip.tips || []).forEach(tip => { tipMap[tip.techId] = tip })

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
          subtotal:         firstLine ? (slip.subtotal || 0) - (slip.discount_amount || 0) : null,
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
    return Object.values(map).sort((a, b) => a.name.localeCompare(b.name)).map(tech => ({
      name: tech.name, slipCount: tech.slipIds.size,
      revenue:    parseFloat(tech.revenue.toFixed(2)),
      commission: parseFloat(tech.commission.toFixed(2)),
      tips:       parseFloat((tech.cashTips + tech.cardTips).toFixed(2)),
      payout:     parseFloat((tech.commission + tech.cashTips + tech.cardTips).toFixed(2)),
    }))
  }, [rows])

  async function handleUploadCorrections(file) {
    if (!file) return
    setCorrectionLoading(true)
    setCorrectionStatus(null)
    try {
      const buf  = await file.arrayBuffer()
      const wb   = XLSX.read(buf, { type: 'array', cellDates: true })
      const ws   = wb.Sheets[wb.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })

      // Find header row containing both "date" and "slip id"
      const headerIdx = rawRows.findIndex(r => {
        const lower = r.map(c => String(c).trim().toLowerCase())
        return lower.includes('date') && lower.includes('slip id')
      })
      if (headerIdx === -1) {
        setCorrectionStatus({ error: t.rawReport_errNoColumns })
        setCorrectionLoading(false)
        return
      }

      const headers  = rawRows[headerIdx].map(c => String(c).trim().toLowerCase())
      const dateCol  = headers.indexOf('date')
      const idCol    = headers.indexOf('slip id')
      const dataRows = rawRows.slice(headerIdx + 1)

      // Build map of slipId -> date, taking the first non-empty date per slip
      const dateMap = {}
      for (const row of dataRows) {
        const slipId = String(row[idCol] ?? '').trim()
        if (!slipId || slipId.length < 8) continue
        // Skip shortened IDs from the "abc123…" display format
        if (slipId.endsWith('…') || slipId.endsWith('...')) continue
        const parsedDate = parseExcelDate(row[dateCol])
        if (!dateMap[slipId] && parsedDate) {
          dateMap[slipId] = parsedDate
        }
      }

      const entries = Object.entries(dateMap)
      if (entries.length === 0) {
        setCorrectionStatus({ error: t.rawReport_errNoPairs })
        setCorrectionLoading(false)
        return
      }

      let updated = 0
      const errors = []
      for (const [slipId, newDate] of entries) {
        try {
          await db.updateSlipDate(slipId, newDate)
          updated++
        } catch {
          errors.push(slipId.slice(0, 8))
        }
      }

      // Reload slips for the current date range
      const fresh = await db.getSlipsByRange(dateFrom, dateTo)
      setAllSlips(fresh)

      setCorrectionStatus({ updated, errors })
    } catch {
      setCorrectionStatus({ error: t.rawReport_errReadFile })
    }
    setCorrectionLoading(false)
    if (correctionFileRef.current) correctionFileRef.current.value = ''
  }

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
      <ReportTabs />
      <div className="flex items-start justify-between mb-4 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.rawReport_title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">{t.rawReport_subtitle}</p>
        </div>
        <div className="flex gap-2 flex-wrap justify-end">
          <button
            onClick={() => correctionFileRef.current?.click()}
            disabled={correctionLoading}
            className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-40"
          >
            <Upload size={16} /> {correctionLoading ? t.rawReport_updating : t.rawReport_uploadCorrections}
          </button>
          <ExportButton onExport={handleExport} disabled={rows.length === 0} />
          <input
            ref={correctionFileRef} type="file" accept=".xlsx,.xls" className="hidden"
            onChange={e => { handleUploadCorrections(e.target.files[0]); e.target.value = '' }}
          />
        </div>
      </div>

      {correctionStatus && (
        <div className={`rounded-lg px-4 py-3 text-sm mb-4 flex items-start justify-between gap-3 ${correctionStatus.error ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
          <div>
            {correctionStatus.error ? correctionStatus.error : (
              <>
                <span className="font-medium">{correctionStatus.updated} {correctionStatus.updated !== 1 ? t.rawReport_slipsUpdated : t.rawReport_slipUpdated}</span>
                {correctionStatus.errors.length > 0 && (
                  <p className="text-xs mt-0.5 opacity-80">{t.rawReport_updateFailed} {correctionStatus.errors.join(', ')}</p>
                )}
                <p className="text-xs mt-1 text-green-600">{t.rawReport_updateHint}</p>
              </>
            )}
          </div>
          <button onClick={() => setCorrectionStatus(null)} className="shrink-0 opacity-60 hover:opacity-100"><X size={15} /></button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
        <div className="flex flex-wrap gap-2 mb-4">
          {PRESETS.map(p => (
            <button key={p.key} onClick={() => applyPreset(p.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${preset === p.key ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {t[p.labelKey]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.rawReport_from}</label>
            <input type="date" value={dateFrom}
              onChange={e => { setDateFrom(e.target.value); setPreset('custom') }}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.rawReport_to}</label>
            <input type="date" value={dateTo}
              onChange={e => { setDateTo(e.target.value); setPreset('custom') }}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <MultiSelect label={t.rawReport_nailTech} options={techs.map(tc => ({ id: tc.id, name: tc.name }))}    selected={selectedTechs}    onChange={setSelectedTechs} />
          <MultiSelect label={t.rawReport_service}  options={services.map(s => ({ id: s.id, name: s.name }))} selected={selectedServices} onChange={setSelectedServices} />
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.rawReport_paymentMethod}</label>
            <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500">
              {PAYMENT_OPTIONS.map(o => <option key={o.key} value={o.key}>{t[o.labelKey]}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-44">
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.rawReport_clientName}</label>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input type="text" value={clientSearch} onChange={e => setClientSearch(e.target.value)}
                placeholder={t.rawReport_searchClient}
                className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
            </div>
          </div>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
          {[
            [t.rawReport_slips,      summary.slipCount],
            [t.rawReport_revenue,    fmt(summary.totalRevenue)],
            [t.rawReport_commission, fmt(summary.totalCommission)],
            [t.rawReport_tips,       fmt(summary.totalTips)],
            [t.rawReport_discounts,  summary.totalDiscounts > 0 ? `-${fmt(summary.totalDiscounts)}` : '$0.00'],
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
          <p className="text-center py-12 text-gray-400 text-sm">{t.loading}</p>
        ) : rows.length === 0 ? (
          <p className="text-center py-12 text-gray-400 text-sm">{t.rawReport_noResults}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs whitespace-nowrap">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {[
                    t.rawReport_colDate, t.rawReport_colSlipId, t.rawReport_colClient,
                    t.rawReport_colService, t.rawReport_colTech, t.rawReport_colPrice,
                    t.rawReport_colCommPct, t.rawReport_commission,
                    t.rawReport_colCashTip, t.rawReport_colCardTip, t.rawReport_colDiscount,
                    t.rawReport_colPayment, t.rawReport_colSubtotal, t.rawReport_colTax, t.rawReport_colTotal,
                  ].map(col => (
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
                  <td className="px-3 py-2.5 text-gray-700" colSpan={2}>{summary.slipCount} {t.rawReport_slips} · {summary.lineCount} {t.rawReport_lines}</td>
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
