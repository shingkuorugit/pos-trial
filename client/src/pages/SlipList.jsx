import { useState, useMemo, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { fmt, calcTax, calcTotal, calcCommission, torontoToday } from '../utils/calculations.js'
import { Plus, Eye, AlertCircle, ChevronLeft, ChevronRight, Upload, Download, X, CheckCircle } from 'lucide-react'
import * as XLSX from 'xlsx'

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
  const isManager = role === 'manager' || role === 'owner'
  const TODAY = torontoToday()

  const [selectedDate, setSelectedDate] = useState(TODAY)
  const [allSlips,     setAllSlips]     = useState([])
  const [loading,      setLoading]      = useState(true)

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
    if (!isManager) list = list.filter(s => s.created_by === user.id)
    return list.sort((a, b) => b.created_at.localeCompare(a.created_at))
  }, [allSlips, isManager, user.id])

  const activeSlips    = slips.filter(s => !s.is_voided)
  const totalRevenue   = activeSlips.reduce((sum, s) => sum + (s.subtotal || 0) - (s.discount_amount || 0), 0)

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
      'Client Name', 'Tech Name', 'Service Name', 'Price',
      'Cash Tip', 'Card Tip',
      'Cash Payment', 'Credit Payment', 'Debit Payment', 'Gift Card Payment',
      'Discount Amount', 'Discount Reason', 'Notes',
    ]
    const example = ['Jane Smith', 'Cherry', 'Gel Manicure', 45, 5, 0, 55.85, 0, 0, 0, 0, '', '']
    const ws = XLSX.utils.aoa_to_sheet([headers, example])
    ws['!cols'] = headers.map(() => ({ wch: 18 }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Batch Import')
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

    const payloads = []
    const errors   = []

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

      const taxAmt = calcTax(price, discAmt, taxRate)
      const total  = calcTotal(price, discAmt, taxAmt)
      const paySum = cashPay + creditPay + debitPay + giftPay

      // If payment exceeds service total and no explicit tips were entered,
      // treat the excess as a tip on whichever payment method was used.
      let derivedCashTip = cashTip
      let derivedCardTip = cardTip
      if (cashTip === 0 && cardTip === 0 && paySum > total + 0.02) {
        const excess = parseFloat((paySum - total).toFixed(2))
        if (cashPay > 0) derivedCashTip = excess
        else derivedCardTip = excess
      }

      const expectedTotal = total + derivedCashTip + derivedCardTip
      if (paySum > 0 && Math.abs(paySum - expectedTotal) > 2.00) {
        errors.push(`Row ${rowNum}: payments total ${fmt(paySum)} but slip total is ${fmt(expectedTotal)} — check amounts`)
        continue
      }

      const finalCash   = paySum === 0 ? expectedTotal : cashPay
      const finalCredit = paySum === 0 ? 0 : creditPay
      const finalDebit  = paySum === 0 ? 0 : debitPay
      const finalGift   = paySum === 0 ? 0 : giftPay
      const commPct     = tech.commission_pct ?? 0
      const commBase    = (svc?.price > 0) ? svc.price : price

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
        subtotal:          price,
        tax_amount:        taxAmt,
        surcharge_amount:  0,
        total,
        notes:             notes || null,
        line_items: [{
          techId:            tech.id,
          techName:          tech.name,
          techCommissionPct: commPct,
          serviceId:         svc?.id ?? null,
          serviceName:       svc?.name ?? serviceName,
          serviceCategory:   svc?.category ?? '',
          price,
          commission_base:   commBase,
          commission_amount: calcCommission(commBase, commPct),
        }],
        tips: (derivedCashTip > 0 || derivedCardTip > 0) ? [{
          techId:   tech.id,
          techName: tech.name,
          cash_tip: derivedCashTip,
          card_tip: derivedCardTip,
        }] : [],
      })
    }

    setBatchLoading(false)

    if (errors.length === 0) {
      // All rows valid — import immediately
      await doImport(payloads)
    } else {
      // Some rows have errors — wait for user to decide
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
    if (next <= TODAY) setSelectedDate(next)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Transactions</h1>
          <div className="flex items-center gap-0.5 mt-1.5">
            <button onClick={() => stepDate(-1)} className="p-1 hover:bg-gray-100 rounded text-gray-500" title="Previous day">
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              value={selectedDate}
              max={TODAY}
              onChange={e => { if (e.target.value <= TODAY) setSelectedDate(e.target.value) }}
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
                Today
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
              <Upload size={16} /> Batch Import
            </button>
          )}
          <Link
            to="/slips/new"
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 transition-colors"
          >
            <Plus size={16} /> New Entry
          </Link>
        </div>
      </div>

      {/* Batch Import Modal */}
      {showBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold text-gray-900">Batch Import Slips</h2>
              <button onClick={() => setShowBatch(false)} className="p-1 hover:bg-gray-100 rounded-lg">
                <X size={18} className="text-gray-500" />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Date for this batch</label>
              <input
                type="date"
                value={batchDate}
                max={TODAY}
                onChange={e => { if (e.target.value <= TODAY) { setBatchDate(e.target.value); setBatchIds(loadBatchIds(e.target.value)); setBatchStatus(null); setBatchPending(null) } }}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>

            <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 mb-4 text-sm text-gray-600">
              <p className="font-medium text-gray-800 mb-1">How it works</p>
              <ol className="list-decimal list-inside space-y-1 text-xs text-gray-500">
                <li>Download the template below</li>
                <li>Fill in one row per service (one slip per row)</li>
                <li>Set the date above and upload the file</li>
              </ol>
            </div>

            <button
              onClick={downloadTemplate}
              className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 rounded-lg py-2.5 text-sm font-medium hover:bg-gray-50 mb-3"
            >
              <Download size={15} /> Download Template
            </button>

            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleBatchImport} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={batchLoading}
              className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-50 mb-4"
            >
              <Upload size={15} /> {batchLoading ? 'Importing…' : 'Upload & Import'}
            </button>

            {batchPending && (
              <div className="flex flex-col gap-2">
                <div className="text-sm font-medium text-gray-800">
                  {batchPending.payloads.length} row{batchPending.payloads.length !== 1 ? 's' : ''} ready, {batchPending.errors.length} with errors:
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
                    {batchLoading ? 'Importing…' : `Submit ${batchPending.payloads.length} valid row${batchPending.payloads.length !== 1 ? 's' : ''}`}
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
                {batchLoading ? 'Removing…' : `Remove imported batch (${batchIds.length} slip${batchIds.length !== 1 ? 's' : ''})`}
              </button>
            )}

            {batchStatus && (
              <div className="flex flex-col gap-2">
                {batchStatus.success > 0 && (
                  <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">
                    <CheckCircle size={15} />
                    {batchStatus.success} slip{batchStatus.success !== 1 ? 's' : ''} imported successfully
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
          <p className="text-xs text-gray-500 mb-1">Slips</p>
          <p className="text-2xl font-bold text-gray-900">{loading ? '—' : activeSlips.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Revenue (pre-tax)</p>
          <p className="text-2xl font-bold text-gray-900">{loading ? '—' : fmt(totalRevenue)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Voided</p>
          <p className="text-2xl font-bold text-gray-400">{loading ? '—' : slips.filter(s => s.is_voided).length}</p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-400 text-sm">
          Loading…
        </div>
      ) : slips.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <AlertCircle className="mx-auto mb-3 text-gray-300" size={40} />
          <p className="text-gray-500">No slips for this date</p>
          {selectedDate === TODAY && (
            <Link to="/slips/new" className="inline-block mt-4 text-pink-600 text-sm font-medium hover:underline">
              Create the first slip
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {slips.map(slip => {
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
            return (
              <Link
                key={slip.id}
                to={`/slips/${slip.id}`}
                className={`bg-white rounded-xl border p-4 flex items-center gap-4 hover:border-pink-200 hover:shadow-sm transition-all ${
                  slip.is_voided ? 'opacity-50 border-gray-200' : 'border-gray-200'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="font-medium text-gray-900 truncate">{slip.clientName || 'Walk-in'}</span>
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
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold text-gray-900">{fmt(slip.total)}</p>
                  <p className="text-xs text-gray-400">
                    {slip.line_items?.length ?? 0} service{slip.line_items?.length !== 1 ? 's' : ''}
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
