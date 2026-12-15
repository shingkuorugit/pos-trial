import { useState, useMemo, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { fmt, calcTax, calcTotal, calcCommission, torontoToday } from '../utils/calculations.js'
import { Search, Plus, Eye, AlertCircle, ChevronLeft, ChevronRight, Upload, Download, X, CheckCircle } from 'lucide-react'
import { isFrontDesk } from '../utils/roles.js'
import * as XLSX from 'xlsx'
import { PAY_KINDS, kindsOf, tipsOf, filterSlips, sortSlips } from '../utils/slipFilter.mjs'

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

export default function SlipList() {
  const { user, role } = useAuth()
  const { t, lang } = useLanguage()
  const vi = lang === 'vi'
  const isOwner   = role === 'owner'
  const isManager = role === 'manager' || isOwner
  const seesAll   = isFrontDesk(role)
  const TODAY   = torontoToday()
  const minDate = isOwner ? null : addDays(TODAY, -14)

  const [selectedDate, setSelectedDate] = useState(TODAY)
  const [allSlips,     setAllSlips]     = useState([])
  const [loading,      setLoading]      = useState(true)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [onlyTips, setOnlyTips] = useState(false)
  const [onlyDiscount, setOnlyDiscount] = useState(false)

  const [showBatch,    setShowBatch]    = useState(false)
  const [batchDate,    setBatchDate]    = useState(TODAY)
  const [batchStatus,  setBatchStatus]  = useState(null)
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchPending, setBatchPending] = useState(null)
  const [batchIds,     setBatchIds]     = useState([])
  const fileRef = useRef(null)

  function loadBatchIds(date) {
    try { return JSON.parse(localStorage.getItem(`batch_${date}`) || '[]') } catch { return [] }
  }
  function saveBatchIds(date, ids) {
    if (ids.length > 0) localStorage.setItem(`batch_${date}`, JSON.stringify(ids))
    else localStorage.removeItem(`batch_${date}`)
  }

  useEffect(() => {
    setLoading(true)
    db.getSlipsByDate(selectedDate).then(data => {
      setAllSlips(data)
      setLoading(false)
    })
  }, [selectedDate])

  const slips = useMemo(() => {
    let list = allSlips
    if (!seesAll) list = list.filter(s => s.created_by === user.id)
    return list
  }, [allSlips, seesAll, user.id])
  const shown = useMemo(() => sortSlips(filterSlips(slips, { q, kind, onlyTips, onlyDiscount }), sortBy), [slips, q, kind, onlyTips, onlyDiscount, sortBy])
  const filtering = !!(q || kind || onlyTips || onlyDiscount)

  const activeSlips    = slips.filter(s => !s.is_voided)
  const totalRevenue   = activeSlips.reduce((sum, s) => sum + (s.subtotal || 0), 0)

  function openBatch() {
    const date = selectedDate
    setBatchDate(date)
    setBatchStatus(null)
    setBatchPending(null)
    setBatchIds(loadBatchIds(date))
    setShowBatch(true)
  }

  function downloadTemplate() {
    const headers = [
      'Slip #', 'Client Name', 'Tech Name', 'Service Name', 'Price',
      'Cash Tip', 'Card Tip',
      'Cash Payment', 'Credit Payment', 'Debit Payment', 'Gift Card Payment',
      'Discount Amount', 'Discount Reason', 'Notes',
    ]
    const examples = [
      [1, 'Jane Smith', 'Cherry', 'Gel Manicure', 45, 5, 0, 55.85, 0, 0, 0, 0, '', ''],
      [2, 'Xana Chen',  'Cherry', 'Gel Manicure', 45, 5, 0, 98.40, 0, 0, 0, 0, '', ''],
      [2, 'Xana Chen',  'Cece',   'Pedicure',     35, 3, 0, 0,     0, 0, 0, 0, '', ''],
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, ...examples])
    ws['!cols'] = headers.map(() => ({ wch: 18 }))

    const instructions = [
      ['BATCH IMPORT INSTRUCTIONS'],
      [''],
      ['OVERVIEW'],
      ['Fill in one row per service performed. Use the "Batch Import" sheet for your data.'],
      [''],
      ['COLUMNS'],
      ['Slip #',            'Group multiple services into one slip. Use the same number for services done in the same transaction. Leave blank to treat each row as its own slip.'],
      ['Client Name',       'Client first and last name. Leave blank for walk-ins.'],
      ['Tech Name',         'Must match exactly the tech name in the system (spelling matters).'],
      ['Service Name',      'Should match a service in the catalog. If not found, the price you enter will be used.'],
      ['Price',             'Service price before tax and discount. Required.'],
      ['Cash Tip',          'Cash tip amount for this tech. Enter on each tech\'s row individually.'],
      ['Card Tip',          'Card/credit tip amount for this tech. Enter on each tech\'s row individually.'],
      ['Cash Payment',      'Amount paid in cash. For multi-tech slips, only fill this on one row.'],
      ['Credit Payment',    'Amount paid by credit card. For multi-tech slips, only fill this on one row.'],
      ['Debit Payment',     'Amount paid by debit card. For multi-tech slips, only fill this on one row.'],
      ['Gift Card Payment', 'Amount paid by gift card. For multi-tech slips, only fill this on one row.'],
      ['Discount Amount',   'Dollar discount applied to the slip (enter as positive number, e.g. 10 not -10).'],
      ['Discount Reason',   'Optional note explaining the discount.'],
      ['Notes',             'Any additional notes for the slip.'],
      [''],
      ['PAYMENT RULES'],
      ['- Payment = Service Total (price - discount + tax) + Tips'],
      ['- A variance of up to $2.00 is accepted automatically.'],
      ['- If payment columns are all left blank, cash payment is assumed for the full amount.'],
      ['- For multi-tech slips, put the full payment on any one row and leave the others as 0.'],
      [''],
      ['MULTI-TECH EXAMPLE (Slip #2 in the template)'],
      ['- Cherry did a Gel Manicure ($45) with a $5 tip'],
      ['- Cece did a Pedicure ($35) with a $3 tip'],
      ['- Subtotal: $80 | Tax (13%): $10.40 | Total: $90.40 | Tips: $8 | Payment: $98.40'],
      ['- Payment goes on Cherry\'s row; Cece\'s row has 0 for payment'],
    ]
    const wsInstructions = XLSX.utils.aoa_to_sheet(instructions)
    wsInstructions['!cols'] = [{ wch: 22 }, { wch: 80 }]

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Batch Import')
    XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions')
    XLSX.writeFile(wb, 'batch_slip_template.xlsx')
  }

  async function handleBatchImport(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setBatchLoading(true)
    setBatchStatus(null)
    setBatchPending(null)

    const [techs, services, settings] = await Promise.all([
      db.getTechs(), db.getServices(), db.getSettings(),
    ])
    const taxRate = settings.tax_rate ?? 0.13

    const buf  = await file.arrayBuffer()
    const wb   = XLSX.read(buf)
    const ws   = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1 })

    const headerIdx = rows.findIndex(r =>
      r.some(c => String(c ?? '').toLowerCase().includes('tech name'))
    )
    if (headerIdx < 0) {
      setBatchStatus({ success: 0, errors: ['Could not find header row. Make sure you are using the downloaded template.'] })
      setBatchLoading(false)
      return
    }

    const headers = rows[headerIdx].map(h => String(h ?? '').toLowerCase().trim())
    const col = name => headers.indexOf(name)
    const dataRows = rows.slice(headerIdx + 1).filter(r =>
      r.some(c => c !== null && c !== undefined && c !== '')
    )

    const errors = []

    // ── Phase 1: Parse and validate each row individually ──
    const parsedRows = []
    let autoIdx = 0

    for (let i = 0; i < dataRows.length; i++) {
      const r      = dataRows[i]
      const rowNum = headerIdx + i + 2

      const techName    = String(r[col('tech name')]    ?? '').trim()
      const serviceName = String(r[col('service name')] ?? '').trim()
      const price       = parseFloat(r[col('price')])   || 0

      if (!techName || !serviceName || price <= 0) {
        errors.push(`Row ${rowNum}: tech name, service name, and price are required`)
        continue
      }

      const tech = techs.find(t => t.name.toLowerCase() === techName.toLowerCase())
      if (!tech) {
        errors.push(`Row ${rowNum}: tech "${techName}" not found — check spelling`)
        continue
      }

      const slipNum    = String(r[col('slip #')] ?? '').trim()
      const svc        = services.find(s => s.name.toLowerCase() === serviceName.toLowerCase())
      const cashTip    = parseFloat(r[col('cash tip')])          || 0
      const cardTip    = parseFloat(r[col('card tip')])          || 0
      const cashPay    = parseFloat(r[col('cash payment')])      || 0
      const creditPay  = parseFloat(r[col('credit payment')])    || 0
      const debitPay   = parseFloat(r[col('debit payment')])     || 0
      const giftPay    = parseFloat(r[col('gift card payment')]) || 0
      const discAmt    = Math.abs(parseFloat(r[col('discount amount')]) || 0)
      const discReason = String(r[col('discount reason')] ?? '').trim()
      const notes      = String(r[col('notes')]           ?? '').trim()
      const clientName = String(r[col('client name')]     ?? '').trim() || 'Walk-in'

      parsedRows.push({
        rowNum,
        slipKey: slipNum !== '' ? `slip_${slipNum}` : `auto_${autoIdx++}`,
        tech, svc, serviceName, price,
        cashTip, cardTip,
        cashPay, creditPay, debitPay, giftPay,
        discAmt, discReason, notes, clientName,
      })
    }

    // ── Phase 2: Group rows by Slip # ──
    const groups = new Map()
    for (const row of parsedRows) {
      if (!groups.has(row.slipKey)) groups.set(row.slipKey, [])
      groups.get(row.slipKey).push(row)
    }

    // ── Phase 3: Validate and build one payload per group ──
    const payloads = []

    for (const groupRows of groups.values()) {
      const rowNums = groupRows.map(r => `Row ${r.rowNum}`).join(', ')

      const subtotal   = parseFloat(groupRows.reduce((s, r) => s + r.price, 0).toFixed(2))
      const discAmt    = groupRows.find(r => r.discAmt    > 0)?.discAmt    ?? 0
      const discReason = groupRows.find(r => r.discReason)?.discReason     ?? ''
      const clientName = groupRows.find(r => r.clientName !== 'Walk-in')?.clientName ?? 'Walk-in'
      const notes      = groupRows.find(r => r.notes)?.notes               ?? ''

      const cashPay   = parseFloat(groupRows.reduce((s, r) => s + r.cashPay,   0).toFixed(2))
      const creditPay = parseFloat(groupRows.reduce((s, r) => s + r.creditPay, 0).toFixed(2))
      const debitPay  = parseFloat(groupRows.reduce((s, r) => s + r.debitPay,  0).toFixed(2))
      const giftPay   = parseFloat(groupRows.reduce((s, r) => s + r.giftPay,   0).toFixed(2))
      const paySum    = parseFloat((cashPay + creditPay + debitPay + giftPay).toFixed(2))

      const totalCashTip = parseFloat(groupRows.reduce((s, r) => s + r.cashTip, 0).toFixed(2))
      const totalCardTip = parseFloat(groupRows.reduce((s, r) => s + r.cardTip, 0).toFixed(2))

      const taxAmt = calcTax(subtotal, discAmt, taxRate)
      const total  = calcTotal(subtotal, discAmt, taxAmt)

      let derivedCashTip = totalCashTip
      let derivedCardTip = totalCardTip
      if (totalCashTip === 0 && totalCardTip === 0 && paySum > total + 0.02) {
        const excess = parseFloat((paySum - total).toFixed(2))
        if (cashPay > 0) derivedCashTip = excess
        else derivedCardTip = excess
      }

      const expectedTotal = total + derivedCashTip + derivedCardTip
      if (paySum > 0 && Math.abs(paySum - expectedTotal) > 2.00) {
        errors.push(`${rowNums}: payments total ${fmt(paySum)} but slip total is ${fmt(expectedTotal)} — check amounts`)
        continue
      }

      const finalCash   = paySum === 0 ? expectedTotal : cashPay
      const finalCredit = paySum === 0 ? 0 : creditPay
      const finalDebit  = paySum === 0 ? 0 : debitPay
      const finalGift   = paySum === 0 ? 0 : giftPay

      // Build per-tech tips, merging rows for the same tech
      const tipMap = {}
      for (const r of groupRows) {
        if (r.cashTip > 0 || r.cardTip > 0) {
          if (!tipMap[r.tech.id]) tipMap[r.tech.id] = { techId: r.tech.id, techName: r.tech.name, cash_tip: 0, card_tip: 0 }
          tipMap[r.tech.id].cash_tip += r.cashTip
          tipMap[r.tech.id].card_tip += r.cardTip
        }
      }

      // If tips were auto-derived (no explicit tip columns), assign to first tech
      if (derivedCashTip > totalCashTip || derivedCardTip > totalCardTip) {
        const firstTech = groupRows[0].tech
        if (!tipMap[firstTech.id]) tipMap[firstTech.id] = { techId: firstTech.id, techName: firstTech.name, cash_tip: 0, card_tip: 0 }
        tipMap[firstTech.id].cash_tip += derivedCashTip - totalCashTip
        tipMap[firstTech.id].card_tip += derivedCardTip - totalCardTip
      }

      payloads.push({
        date:              batchDate,
        clientId:          null,
        clientName,
        created_by:        user.id,
        status:            'open',
        is_voided:         false,
        discount_amount:   discAmt,
        discount_reason:   discReason || null,
        payment_cash:      finalCash,
        payment_credit:    finalCredit,
        payment_debit:     finalDebit,
        payment_gift_card: finalGift,
        tax_rate:          taxRate,
        subtotal,
        tax_amount:        taxAmt,
        surcharge_amount:  0,
        total,
        notes:             notes || null,
        line_items: groupRows.map(r => {
          const commPct  = r.tech.commission_pct ?? 0
          const commBase = (r.svc?.price > 0) ? r.svc.price : r.price
          return {
            techId:            r.tech.id,
            techName:          r.tech.name,
            techCommissionPct: commPct,
            serviceId:         r.svc?.id ?? null,
            serviceName:       r.svc?.name ?? r.serviceName,
            serviceCategory:   r.svc?.category ?? '',
            price:             r.price,
            commission_base:   commBase,
            commission_amount: calcCommission(commBase, commPct),
          }
        }),
        tips: Object.values(tipMap),
      })
    }

    setBatchLoading(false)

    if (errors.length === 0) {
      await doImport(payloads)
    } else {
      setBatchPending({ payloads, errors })
    }
  }

  async function doImport(payloads) {
    setBatchLoading(true)
    let success = 0
    const saveErrors = []
    const importedIds = []

    for (const payload of payloads) {
      try {
        const saved = await db.addSlip(payload)
        if (saved?.id) importedIds.push(saved.id)
        success++
      } catch {
        saveErrors.push(`Row for ${payload.clientName}: failed to save`)
      }
    }

    setBatchPending(null)
    setBatchStatus({ success, errors: saveErrors })
    if (importedIds.length > 0) {
      const merged = [...loadBatchIds(batchDate), ...importedIds]
      saveBatchIds(batchDate, merged)
      setBatchIds(merged)
    }
    setBatchLoading(false)
    if (success > 0 && batchDate === selectedDate) {
      db.getSlipsByDate(selectedDate).then(setAllSlips)
    }
  }

  async function removeLastBatch() {
    if (!batchIds?.length) return
    setBatchLoading(true)
    await db.deleteSlips(batchIds)
    saveBatchIds(batchDate, [])
    setBatchIds([])
    setBatchStatus(null)
    setBatchLoading(false)
    if (batchDate === selectedDate) {
      db.getSlipsByDate(selectedDate).then(setAllSlips)
    }
  }

  function stepDate(delta) {
    const next = addDays(selectedDate, delta)
    if (next > TODAY) return
    if (minDate && next < minDate) return
    setSelectedDate(next)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.slips_title}</h1>
          <div className="flex items-center gap-0.5 mt-1.5">
            <button
              onClick={() => stepDate(-1)}
              disabled={minDate ? selectedDate <= minDate : false}
              className="p-1 hover:bg-gray-100 rounded text-gray-500 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Previous day"
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              value={selectedDate}
              max={TODAY}
              min={minDate || undefined}
              onChange={e => {
                const v = e.target.value
                if (v > TODAY) return
                if (minDate && v < minDate) return
                setSelectedDate(v)
              }}
              className="border border-gray-200 rounded-lg px-2.5 py-1 text-sm text-gray-700 font-medium focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
            />
            <button
              onClick={() => stepDate(1)}
              disabled={selectedDate >= TODAY}
              className="p-1 hover:bg-gray-100 rounded text-gray-500 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Next day"
            >
              <ChevronRight size={16} />
            </button>
            {selectedDate !== TODAY && (
              <button onClick={() => setSelectedDate(TODAY)} className="ml-2 text-xs text-pink-600 font-medium hover:underline">
                {t.today}
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-2">
          {isManager && (
            <button
              onClick={openBatch}
              className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50"
            >
              <Upload size={16} /> {t.slips_batchImport}
            </button>
          )}
          <Link
            to="/slips/new"
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 transition-colors"
          >
            <Plus size={16} /> {t.slips_newEntry}
          </Link>
        </div>
      </div>

      {/* Batch Import Modal */}
      {showBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-gray-900">{t.batch_title}</h2>
              <button onClick={() => setShowBatch(false)} className="p-1 hover:bg-gray-100 rounded-lg">
                <X size={18} className="text-gray-500" />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">{t.batch_dateLabel}</label>
              <input
                type="date"
                value={batchDate}
                max={TODAY}
                onChange={e => { if (e.target.value <= TODAY) { setBatchDate(e.target.value); setBatchIds(loadBatchIds(e.target.value)); setBatchStatus(null); setBatchPending(null) } }}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>

            <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 mb-4 text-sm text-gray-600">
              <p className="font-medium text-gray-800 mb-1">{t.batch_howItWorks}</p>
              <ol className="list-decimal list-inside space-y-1 text-xs text-gray-500">
                <li>{t.batch_step1}</li>
                <li>{t.batch_step2}</li>
                <li>{t.batch_step3}</li>
                <li>{t.batch_step4}</li>
              </ol>
            </div>

            <button
              onClick={downloadTemplate}
              className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 rounded-lg py-2.5 text-sm font-medium hover:bg-gray-50 mb-3"
            >
              <Download size={15} /> {t.batch_downloadTpl}
            </button>

            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleBatchImport} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={batchLoading}
              className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-50 mb-4"
            >
              <Upload size={15} /> {batchLoading ? t.batch_importing : t.batch_uploadImport}
            </button>

            {batchPending && (
              <div className="flex flex-col gap-2">
                <div className="text-sm font-medium text-gray-800">
                  {batchPending.payloads.length} {batchPending.payloads.length !== 1 ? t.batch_rowsReady : t.batch_rowReady}, {batchPending.errors.length} {t.batch_withErrors}
                </div>
                <div className="max-h-40 overflow-y-auto flex flex-col gap-1">
                  {batchPending.errors.map((err, i) => (
                    <div key={i} className="text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</div>
                  ))}
                </div>
                <div className="flex gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => { setBatchPending(null); setBatchStatus(null) }}
                    className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm font-medium hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={batchLoading || batchPending.payloads.length === 0}
                    onClick={() => doImport(batchPending.payloads)}
                    className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50"
                  >
                    {batchLoading ? t.batch_importing : `${t.batch_submitValid} ${batchPending.payloads.length} ${batchPending.payloads.length !== 1 ? t.batch_validRows : t.batch_validRow}`}
                  </button>
                </div>
              </div>
            )}

            {batchIds.length > 0 && (
              <button
                type="button"
                disabled={batchLoading}
                onClick={removeLastBatch}
                className="w-full border border-red-300 text-red-600 rounded-lg py-2 text-sm font-medium hover:bg-red-50 disabled:opacity-50"
              >
                {batchLoading ? t.batch_removing : `${t.batch_removeImported} (${batchIds.length} ${batchIds.length !== 1 ? t.batch_slips : t.batch_slip})`}
              </button>
            )}

            {batchStatus && (
              <div className="flex flex-col gap-2">
                {batchStatus.success > 0 && (
                  <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">
                    <CheckCircle size={15} />
                    {batchStatus.success} {batchStatus.success !== 1 ? t.batch_importedOk : t.batch_importedOk1}
                  </div>
                )}
                {batchStatus.errors.map((err, i) => (
                  <div key={i} className="text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.slips_slips}</p>
          <p className="text-2xl font-bold text-gray-900">{loading ? '—' : activeSlips.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.slips_revenue}</p>
          <p className="text-2xl font-bold text-gray-900">{loading ? '—' : fmt(totalRevenue)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.slips_voided}</p>
          <p className="text-2xl font-bold text-gray-400">{loading ? '—' : slips.filter(s => s.is_voided).length}</p>
        </div>
      </div>

      {!loading && slips.length > 0 && (
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex gap-3">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder={vi ? 'Lọc theo khách, thợ, dịch vụ, loại thanh toán hoặc số tiền…' : 'Filter by client, tech, service, payment type or amount…'}
                className="w-full border border-gray-200 rounded-xl pl-9 pr-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500" />
            </div>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white">
              <option value="newest">{vi ? 'Mới nhất' : 'Newest first'}</option>
              <option value="oldest">{vi ? 'Cũ nhất' : 'Oldest first'}</option>
              <option value="high">{vi ? 'Cao nhất' : 'Highest total'}</option>
              <option value="low">{vi ? 'Thấp nhất' : 'Lowest total'}</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" onClick={() => setKind('')} className={`px-3 py-1.5 rounded-full text-xs font-medium border ${kind === '' ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-600 border-gray-200'}`}>{vi ? 'Tất cả' : 'All'} ({activeSlips.length})</button>
            {PAY_KINDS.map(k => {
              const list = activeSlips.filter(sl => (sl[k.field] || 0) > 0)
              if (!list.length) return null
              const total = list.reduce((a, sl) => a + (sl[k.field] || 0), 0)
              return (
                <button key={k.key} type="button" onClick={() => setKind(kind === k.key ? '' : k.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border ${kind === k.key ? 'ring-2 ring-offset-1 ring-gray-800' : ''} ${k.badge} border-transparent`}>
                  {vi ? k.vi : k.en} ({list.length}) · {fmt(total)}
                </button>
              )
            })}
            <label className="flex items-center gap-1.5 text-xs text-gray-600 ml-2"><input type="checkbox" checked={onlyTips} onChange={e => setOnlyTips(e.target.checked)} className="accent-pink-600" />{vi ? 'Có tip' : 'With tips'}</label>
            <label className="flex items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={onlyDiscount} onChange={e => setOnlyDiscount(e.target.checked)} className="accent-pink-600" />{vi ? 'Có giảm giá' : 'Discounted'}</label>
            {filtering && <span className="text-xs text-gray-500 ml-auto">{shown.length} / {slips.length}{shown.length ? ' · ' + fmt(shown.filter(x => !x.is_voided).reduce((a, x) => a + (x.total || 0), 0)) : ''}</span>}
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-400 text-sm">
          Loading…
        </div>
      ) : slips.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <AlertCircle className="mx-auto mb-3 text-gray-300" size={40} />
          <p className="text-gray-500">{t.slips_noSlips}</p>
          {selectedDate === TODAY && (
            <Link to="/slips/new" className="inline-block mt-4 text-pink-600 text-sm font-medium hover:underline">
              {t.slips_createFirst}
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {shown.length === 0 && <p className="text-center text-sm text-gray-400 py-8">{vi ? 'Không có giao dịch nào khớp.' : 'No transactions match.'}</p>}
          {shown.map(slip => {
            const techMap = {}
            slip.line_items?.forEach(li => {
              if (!techMap[li.techId]) techMap[li.techId] = { name: li.techName, services: [], revenue: 0, tip: 0 }
              techMap[li.techId].services.push(li.serviceName)
              techMap[li.techId].revenue += li.price || 0
            })
            slip.tips?.forEach(t => {
              if (techMap[t.techId]) techMap[t.techId].tip += (t.cash_tip || 0) + (t.card_tip || 0)
            })
            const techLines = Object.values(techMap)
            const multiTech = techLines.length > 1
            const kinds = kindsOf(slip)
            const tipTotal = tipsOf(slip)
            const tint = !slip.is_voided && kinds.length === 1 ? kinds[0].card : 'bg-white border-gray-200'
            return (
              <Link
                key={slip.id}
                to={`/slips/${slip.id}`}
                className={`rounded-xl border p-4 flex items-center gap-4 hover:border-pink-300 hover:shadow-sm transition-all ${tint} ${
                  slip.is_voided ? 'opacity-50' : ''
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-medium text-gray-900 truncate">{slip.clientName || 'Walk-in'}</span>
                    {kinds.map(k => <span key={k.key} className={`text-xs px-2 py-0.5 rounded-full shrink-0 font-medium ${k.badge}`}>{vi ? k.vi : k.en}{kinds.length > 1 ? ` ${fmt(slip[k.field])}` : ''}</span>)}
                    {(slip.gift_card_sales || []).length > 0 && <span className="text-xs px-2 py-0.5 rounded-full shrink-0 font-medium bg-purple-100 text-purple-700">{vi ? 'Bán thẻ quà tặng' : 'Gift card sold'}</span>}
                    {slip.is_voided && (
                      <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full shrink-0">Voided</span>
                    )}
                  </div>
                  <div className={`flex flex-col ${multiTech ? 'gap-0' : ''}`}>
                    {techLines.map((t, i) => (
                      <p key={i} className={`${multiTech ? 'text-[10px] leading-[1.35]' : 'text-xs'} text-gray-500 truncate`}>
                        {t.name} – {t.services.join(', ')} – {fmt(t.revenue)}{t.tip > 0 ? ` – ${fmt(t.tip)}` : ''}
                      </p>
                    ))}
                  </div>
                  {slip.collected_by_name && (
                    <p className="text-[11px] text-gray-400 truncate">{t.wk_collectedBy}: {slip.collected_by_name}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold text-gray-900">{fmt((slip.total || 0) + tipTotal + (slip.gift_card_sales_total || 0))}</p>
                  {tipTotal > 0 && <p className="text-xs text-gray-500">{vi ? 'Tip' : 'Tips'} {fmt(tipTotal)}</p>}
                  <p className="text-xs text-gray-400">
                    {slip.line_items?.length ?? 0} {slip.line_items?.length !== 1 ? t.slips_services : t.slips_service}
                  </p>
                </div>
                <Eye size={16} className="text-gray-300 shrink-0" />
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
