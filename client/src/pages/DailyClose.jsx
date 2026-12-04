import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import EndOfDayCheck from '../components/EndOfDayCheck.jsx'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { Lock, ChevronDown, ChevronUp } from 'lucide-react'
import ExportButton from '../components/ExportButton.jsx'
import VoidedToday from '../components/VoidedToday.jsx'
import * as XLSX from 'xlsx'

function StaffBreakdown({ slips }) {
  const [expandedTech, setExpandedTech] = useState(null)
  const { t } = useLanguage()

  const byTech = useMemo(() => {
    const map = {}
    slips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!map[li.techId]) map[li.techId] = { techId: li.techId, name: li.techName, revenue: 0, cash_tips: 0, card_tips: 0 }
        map[li.techId].revenue += li.price || 0
      })
      slip.tips?.forEach(tip => {
        if (!map[tip.techId]) map[tip.techId] = { techId: tip.techId, name: tip.techName, revenue: 0, cash_tips: 0, card_tips: 0 }
        map[tip.techId].cash_tips += tip.cash_tip || 0
        map[tip.techId].card_tips += tip.card_tip || 0
      })
    })
    return Object.values(map).sort((a, b) => a.name.localeCompare(b.name))
  }, [slips])

  function getTechDetail(techId) {
    const rows = []
    slips.forEach(slip => {
      const lines = (slip.line_items || []).filter(li => li.techId === techId)
      if (lines.length === 0) return
      const tip = (slip.tips || []).find(t => t.techId === techId) || {}
      rows.push({
        clientName:  slip.clientName || 'Walk-in',
        services:    lines.map(li => li.serviceName).join(', '),
        amount:      lines.reduce((s, li) => s + (li.price || 0), 0),
        cashTip:     tip.cash_tip || 0,
        cardTip:     tip.card_tip || 0,
      })
    })
    return rows
  }

  if (byTech.length === 0) return null

  const totalRevenue  = byTech.reduce((s, t) => s + t.revenue, 0)
  const totalCashTips = byTech.reduce((s, t) => s + t.cash_tips, 0)
  const totalCardTips = byTech.reduce((s, t) => s + t.card_tips, 0)

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
      <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
        <h2 className="font-semibold text-gray-800 text-sm">{t.close_staffSummary}</h2>
        <p className="text-xs text-gray-400 mt-0.5">{t.close_clickTech}</p>
      </div>
      <div className="grid grid-cols-4 text-xs font-semibold text-gray-500 uppercase px-5 py-2 border-b border-gray-100">
        <span>{t.close_tech}</span>
        <span className="text-right">{t.close_services2}</span>
        <span className="text-right">{t.close_cashTips}</span>
        <span className="text-right">{t.close_cardTips}</span>
      </div>
      {byTech.map(tech => {
        const isOpen = expandedTech === tech.techId
        const detail = isOpen ? getTechDetail(tech.techId) : []
        return (
          <div key={tech.techId} className="border-b border-gray-100 last:border-0">
            <button
              type="button"
              onClick={() => setExpandedTech(isOpen ? null : tech.techId)}
              className="w-full grid grid-cols-4 items-center px-5 py-3 text-sm hover:bg-gray-50 text-left"
            >
              <span className="font-medium text-gray-800 flex items-center gap-1.5">
                {isOpen ? <ChevronUp size={13} className="text-pink-500 shrink-0" /> : <ChevronDown size={13} className="text-gray-400 shrink-0" />}
                {tech.name}
              </span>
              <span className="text-right text-gray-700">{fmt(tech.revenue)}</span>
              <span className="text-right text-gray-600">{tech.cash_tips > 0 ? fmt(tech.cash_tips) : '—'}</span>
              <span className="text-right text-gray-600">{tech.card_tips > 0 ? fmt(tech.card_tips) : '—'}</span>
            </button>
            {isOpen && (
              <div className="bg-pink-50 border-t border-pink-100 px-5 pb-3 pt-2">
                <div className="grid grid-cols-4 text-xs font-semibold text-pink-400 uppercase mb-1.5">
                  <span>{t.close_client}</span>
                  <span>{t.close_service}</span>
                  <span className="text-right">{t.close_amount}</span>
                  <span className="text-right">{t.close_tipsCol}</span>
                </div>
                {detail.map((row, i) => (
                  <div key={i} className="grid grid-cols-4 text-xs text-gray-700 py-1.5 border-t border-pink-100 first:border-0">
                    <span className="font-medium truncate pr-2">{row.clientName}</span>
                    <span className="text-gray-500 truncate pr-2">{row.services}</span>
                    <span className="text-right">{fmt(row.amount)}</span>
                    <span className="text-right">
                      {row.cashTip > 0 && <span className="text-green-700">${row.cashTip.toFixed(2)} cash</span>}
                      {row.cashTip > 0 && row.cardTip > 0 && <span className="text-gray-300 mx-1">/</span>}
                      {row.cardTip > 0 && <span className="text-blue-600">${row.cardTip.toFixed(2)} card</span>}
                      {row.cashTip === 0 && row.cardTip === 0 && <span className="text-gray-300">—</span>}
                    </span>
                  </div>
                ))}
                <div className="grid grid-cols-4 text-xs font-semibold text-gray-700 pt-1.5 mt-1 border-t border-pink-200">
                  <span className="col-span-2">{t.close_total}</span>
                  <span className="text-right">{fmt(detail.reduce((s, r) => s + r.amount, 0))}</span>
                  <span className="text-right text-gray-600">
                    {fmt(detail.reduce((s, r) => s + r.cashTip + r.cardTip, 0))}
                  </span>
                </div>
              </div>
            )}
          </div>
        )
      })}
      <div className="grid grid-cols-4 items-center px-5 py-3 bg-gray-50 font-semibold text-sm border-t border-gray-200">
        <span>{t.close_total}</span>
        <span className="text-right">{fmt(totalRevenue)}</span>
        <span className="text-right">{fmt(totalCashTips)}</span>
        <span className="text-right">{fmt(totalCardTips)}</span>
      </div>
    </div>
  )
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

const TODAY = torontoToday()

const METHODS = [
  { key: 'cash',      labelKey: 'close_cash',      tooltip: 'Envelope Cash' },
  { key: 'credit',    labelKey: 'close_credit',    tooltip: 'Total Credit Amount Received — Credit Sales + HST + Card Tips' },
  { key: 'debit',     labelKey: 'close_debit',     tooltip: 'Total Debit Amount Received — Debit Sales + HST + Card Tips' },
  { key: 'etransfer', labelKey: 'close_eTransfer', tooltip: null },
  { key: 'gift_card', labelKey: 'close_giftCard',  tooltip: null },
]

function Tooltip({ text }) {
  // :hover never fires on a touchscreen — the button is focusable so a tap
  // (which focuses it) reveals the tooltip too; tapping elsewhere blurs it away.
  return (
    <span className="relative group inline-flex items-center ml-1.5">
      <button type="button" className="w-3.5 h-3.5 rounded-full bg-gray-200 text-gray-500 text-[10px] font-bold flex items-center justify-center leading-none select-none cursor-help focus:outline-none focus:ring-2 focus:ring-pink-400">?</button>
      <span className="pointer-events-none absolute left-5 top-0 z-50 hidden group-hover:block group-focus-within:block bg-gray-800 text-white text-xs rounded-lg px-2.5 py-1.5 w-56 whitespace-normal shadow-lg">
        {text}
      </span>
    </span>
  )
}

export default function DailyClose() {
  const { user, role } = useAuth()
  const { t } = useLanguage()
  const [searchParams] = useSearchParams()

  const [selectedDate, setSelectedDate] = useState(() => {
    const d = searchParams.get('date')
    return (d && d <= TODAY) ? d : TODAY
  })
  const isToday    = selectedDate === TODAY
  const daysAgo    = Math.round((new Date(TODAY + 'T12:00:00') - new Date(selectedDate + 'T12:00:00')) / 86400000)
  const canEdit    = daysAgo <= 1 || role === 'owner'

  const [todaySlips,  setTodaySlips]  = useState([])
  const [tillFloat,   setTillFloat]   = useState(150)
  const [loading,     setLoading]     = useState(true)

  const [actual,             setActual]             = useState({ cash: '', credit: '', debit: '', etransfer: '', gift_card: '' })
  const [notes,              setNotes]              = useState('')
  const [cashExpenses,       setCashExpenses]       = useState('')
  const [cashExpensesNotes,  setCashExpensesNotes]  = useState('')
  const [clover,             setClover]             = useState({ tips: '', visa: '', mc: '', amex: '', interac: '' })
  const [submitted,          setSubmitted]          = useState(false)
  const [saveError,          setSaveError]          = useState('')
  const [saving,             setSaving]             = useState(false)

  useEffect(() => {
    setLoading(true)
    setActual({ cash: '', credit: '', debit: '', etransfer: '', gift_card: '' })
    setNotes('')
    setCashExpenses('')
    setCashExpensesNotes('')
    setClover({ tips: '', visa: '', mc: '', amex: '', interac: '' })
    setSubmitted(false)
    setSaveError('')
    async function load() {
      const [slips, existingClose, settings] = await Promise.all([
        db.getSlipsByDate(selectedDate),
        db.getClose(selectedDate),
        db.getSettings(),
      ])
      setTillFloat(settings.till_float ?? 150)
      setTodaySlips(slips.filter(s => !s.is_voided))
      if (existingClose) {
        setActual({
          cash:      String(existingClose.actual_cash),
          credit:    String(existingClose.actual_credit),
          debit:     String(existingClose.actual_debit),
          etransfer: String(existingClose.actual_etransfer ?? ''),
          gift_card: String(existingClose.actual_gift_card),
        })
        setNotes(existingClose.notes ?? '')
        setCashExpenses(existingClose.cash_expenses ? String(existingClose.cash_expenses) : '')
        setCashExpensesNotes(existingClose.cash_expenses_notes ?? '')
        setClover({
          tips:    existingClose.clover_tips    != null ? String(existingClose.clover_tips)    : '',
          visa:    existingClose.clover_visa    != null ? String(existingClose.clover_visa)    : '',
          mc:      existingClose.clover_mc      != null ? String(existingClose.clover_mc)      : '',
          amex:    existingClose.clover_amex    != null ? String(existingClose.clover_amex)    : '',
          interac: existingClose.clover_interac != null ? String(existingClose.clover_interac) : '',
        })
        setSubmitted(true)
      }
      setLoading(false)
    }
    load()
  }, [selectedDate])

  const expected = useMemo(() => ({
    cash:      todaySlips.reduce((s, sl) => s + (sl.payment_cash       || 0), 0),
    credit:    todaySlips.reduce((s, sl) => s + (sl.payment_credit     || 0), 0),
    debit:     todaySlips.reduce((s, sl) => s + (sl.payment_debit      || 0), 0),
    etransfer: todaySlips.reduce((s, sl) => s + (sl.payment_etransfer  || 0), 0),
    gift_card: todaySlips.reduce((s, sl) => s + (sl.payment_gift_card  || 0), 0),
  }), [todaySlips])

  const totalServiceRevenue = todaySlips.reduce((s, sl) => s + (sl.subtotal || 0), 0)
  const totalTax       = todaySlips.reduce((s, sl) => s + (sl.tax_amount       || 0), 0)
  const totalSurcharge = todaySlips.reduce((s, sl) => s + (sl.surcharge_amount || 0), 0)
  const totalCashTips  = todaySlips.reduce((s, sl) =>
    s + (sl.tips || []).reduce((t, tip) => t + (tip.cash_tip || 0), 0), 0)
  const totalCardTips  = todaySlips.reduce((s, sl) =>
    s + (sl.tips || []).reduce((t, tip) => t + (tip.card_tip || 0), 0), 0)
  const totalTips      = totalCashTips + totalCardTips

  const cashExpensesAmt  = parseFloat(cashExpenses) || 0
  const expectedCashNet  = parseFloat((expected.cash - totalCashTips - cashExpensesAmt).toFixed(2))

  const txCounts = {
    cash:      todaySlips.filter(s => (s.payment_cash       || 0) > 0).length,
    credit:    todaySlips.filter(s => (s.payment_credit     || 0) > 0).length,
    debit:     todaySlips.filter(s => (s.payment_debit      || 0) > 0).length,
    etransfer: todaySlips.filter(s => (s.payment_etransfer  || 0) > 0).length,
    gift_card: todaySlips.filter(s => (s.payment_gift_card  || 0) > 0).length,
  }

  const cloverCreditAmt  = (parseFloat(clover.visa) || 0) + (parseFloat(clover.mc) || 0) + (parseFloat(clover.amex) || 0)
  const cloverDebitAmt   = parseFloat(clover.interac) || 0
  const hasCloverCredit  = cloverCreditAmt > 0
  const hasCloverDebit   = cloverDebitAmt  > 0

  function effectiveActual(method) {
    if (method === 'credit' && hasCloverCredit) return cloverCreditAmt
    if (method === 'debit'  && hasCloverDebit)  return cloverDebitAmt
    return parseFloat(actual[method]) || 0
  }

  const totalExpected = parseFloat((expectedCashNet + expected.credit + expected.debit + expected.etransfer + expected.gift_card).toFixed(2))
  const totalActual   = parseFloat(METHODS.reduce((s, m) => s + effectiveActual(m.key), 0).toFixed(2))
  const totalVariance = parseFloat((totalActual - totalExpected).toFixed(2))

  function variance(method) {
    const exp = method === 'cash' ? expectedCashNet : expected[method]
    return parseFloat((effectiveActual(method) - exp).toFixed(2))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaveError('')
    setSaving(true)
    const data = {
      date:               selectedDate,
      expected_cash:       expected.cash,
      expected_credit:     expected.credit,
      expected_debit:      expected.debit,
      expected_etransfer:  expected.etransfer,
      expected_gift_card:  expected.gift_card,
      actual_cash:         parseFloat(actual.cash)       || 0,
      actual_credit:       effectiveActual('credit'),
      actual_debit:        effectiveActual('debit'),
      actual_etransfer:    parseFloat(actual.etransfer)  || 0,
      actual_gift_card:    parseFloat(actual.gift_card)  || 0,
      variance_cash:       variance('cash'),
      variance_credit:     variance('credit'),
      variance_debit:      variance('debit'),
      variance_etransfer:  variance('etransfer'),
      variance_gift_card:  variance('gift_card'),
      closed_by:            user.id,
      closed_at:            new Date().toISOString(),
      notes:                notes || null,
      cash_expenses:        cashExpensesAmt,
      cash_expenses_notes:  cashExpensesNotes || null,
      clover_tips:          parseFloat(clover.tips)    || null,
      clover_visa:          parseFloat(clover.visa)    || null,
      clover_mc:            parseFloat(clover.mc)      || null,
      clover_amex:          parseFloat(clover.amex)    || null,
      clover_interac:       parseFloat(clover.interac) || null,
    }
    try {
      await db.upsertClose(data)
      setSubmitted(true)
    } catch (err) {
      setSaveError(err.message || 'Failed to save — check your connection and try again')
    } finally {
      setSaving(false)
    }
  }

  function handleExport() {
    // Build staff breakdown rows for export
    const staffMap = {}
    todaySlips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!staffMap[li.techId]) staffMap[li.techId] = { name: li.techName, services: 0, cash_tips: 0, card_tips: 0 }
        staffMap[li.techId].services += li.price || 0
      })
      slip.tips?.forEach(tip => {
        if (!staffMap[tip.techId]) staffMap[tip.techId] = { name: tip.techName, services: 0, cash_tips: 0, card_tips: 0 }
        staffMap[tip.techId].cash_tips += tip.cash_tip || 0
        staffMap[tip.techId].card_tips += tip.card_tip || 0
      })
    })
    const staffRows = Object.values(staffMap).sort((a, b) => a.name.localeCompare(b.name))
    const staffTotalServices  = staffRows.reduce((s, t) => s + t.services, 0)
    const staffTotalCashTips  = staffRows.reduce((s, t) => s + t.cash_tips, 0)
    const staffTotalCardTips  = staffRows.reduce((s, t) => s + t.card_tips, 0)

    const ws_data = [
      [`Daily Close — ${selectedDate}`],
      [`Slips: ${todaySlips.length}`],
      [],
      // Revenue summary
      ['REVENUE SUMMARY', 'Services', 'Tax / HST', totalSurcharge !== 0 ? 'Surcharge / Disc.' : null, 'Tips', 'Total Collected'].filter(Boolean),
      ['', totalServiceRevenue, totalTax, totalSurcharge !== 0 ? totalSurcharge : null, totalTips, totalExpected].filter(v => v !== null),
      [],
      // Payment reconciliation
      ['PAYMENT RECONCILIATION', 'Expected', 'Actual', 'Variance'],
      ...METHODS.map(({ key, labelKey }) => [
        t[labelKey],
        key === 'cash' ? expectedCashNet : expected[key],
        effectiveActual(key),
        variance(key),
      ]),
      ['TOTAL', totalExpected, totalActual, totalVariance],
      [],
      // Cash adjustments
      ['CASH ADJUSTMENTS', ''],
      ['Cash tips paid out to techs', -totalCashTips],
      ['Cash expenses', cashExpensesAmt > 0 ? -cashExpensesAmt : 0],
      ...(cashExpensesNotes ? [['Expense notes', cashExpensesNotes]] : []),
      ['Expected cash in envelope', Math.max(expectedCashNet, 0)],
      [],
      // Staff breakdown
      ['STAFF BREAKDOWN', 'Services', 'Cash Tips', 'Card Tips', 'Total Tips'],
      ...staffRows.map(t => [
        t.name,
        t.services,
        t.cash_tips,
        t.card_tips,
        t.cash_tips + t.card_tips,
      ]),
      ['TOTAL', staffTotalServices, staffTotalCashTips, staffTotalCardTips, staffTotalCashTips + staffTotalCardTips],
      [],
      ['Notes', notes || ''],
      [],
      // Day Detail summary row
      ['', 'Services', 'HST', 'Card Tips', 'Discounts/Surcharge', 'Total', 'Clover Credit', 'Clover Debit', 'E-Transfer', 'Gift Card', 'Cash', 'Total Received', 'Variance'],
      ['DAY DETAIL', totalServiceRevenue, totalTax, totalCardTips, totalSurcharge, totalExpected, cloverCreditAmt, cloverDebitAmt, effectiveActual('etransfer'), effectiveActual('gift_card'), parseFloat(actual.cash) || 0, totalActual, totalVariance],
    ]

    const ws = XLSX.utils.aoa_to_sheet(ws_data)
    ws['!cols'] = [
      { wch: 26 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 18 },
      { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 },
      { wch: 12 }, { wch: 16 }, { wch: 12 },
    ]

    const bold = { font: { bold: true } }
    // Bold the section header rows: row 4 (index 3→row4), row 8 (index 7→row8), row 13+ staff header
    const headerRows = [4, 8, 13 + staffRows.length + 2]
    headerRows.forEach(r => {
      ;['A','B','C','D','E','F'].forEach(c => { if (ws[`${c}${r}`]) ws[`${c}${r}`].s = bold })
    })

    // Slip Detail sheet — one row per slip with gift card number column
    const slipHeaders = [
      'Date', 'Client', 'Techs', 'Services',
      'Subtotal', 'Discount', 'Tax', 'Surcharge', 'Total',
      'Tips', 'Grand Total',
      'Cash', 'Credit', 'Debit', 'E-Transfer', 'Gift Card', 'Gift Card #',
      'Notes',
    ]
    const slipRows = todaySlips
      .filter(sl => !sl.is_voided)
      .map(sl => {
        const techNames  = [...new Set((sl.line_items ?? []).map(li => li.techName).filter(Boolean))].join(', ')
        const svcNames   = (sl.line_items ?? []).map(li => li.serviceName).filter(Boolean).join(', ')
        const tipsTotal  = (sl.tips ?? []).reduce((s, t) => s + (t.cash_tip || 0) + (t.card_tip || 0), 0)
        const grandTotal = parseFloat(((sl.total || 0) + tipsTotal).toFixed(2))
        return [
          sl.date,
          sl.clientName ?? 'Walk-in',
          techNames,
          svcNames,
          sl.subtotal         || 0,
          sl.discount_amount  || 0,
          sl.tax_amount       || 0,
          sl.surcharge_amount || 0,
          sl.total            || 0,
          tipsTotal,
          grandTotal,
          sl.payment_cash       || 0,
          sl.payment_credit     || 0,
          sl.payment_debit      || 0,
          sl.payment_etransfer  || 0,
          sl.payment_gift_card  || 0,
          sl.gift_card_number  || '',
          sl.notes             || '',
        ]
      })
    const ws2_data = [slipHeaders, ...slipRows]
    const ws2 = XLSX.utils.aoa_to_sheet(ws2_data)
    ws2['!cols'] = [
      { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 30 },
      { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
      { wch: 10 }, { wch: 12 },
      { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 18 },
      { wch: 20 },
    ]
    // Bold header row
    slipHeaders.forEach((_, i) => {
      const cell = XLSX.utils.encode_cell({ r: 0, c: i })
      if (ws2[cell]) ws2[cell].s = { font: { bold: true } }
    })

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Close')
    XLSX.utils.book_append_sheet(wb, ws2, 'Slip Detail')
    XLSX.writeFile(wb, `daily_close_${selectedDate}.xlsx`)
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.close_title}</h1>
          <div className="flex items-center gap-1 mt-1">
            <button
              onClick={() => setSelectedDate(d => addDays(d, -1))}
              className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none"
            >&lsaquo;</button>
            <span className="text-sm text-gray-600 font-medium px-1">{selectedDate}</span>
            <button
              onClick={() => setSelectedDate(d => addDays(d, 1))}
              disabled={isToday}
              className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none disabled:opacity-30"
            >&rsaquo;</button>
            {!isToday && (
              <button
                onClick={() => setSelectedDate(TODAY)}
                className="ml-2 text-xs text-pink-600 hover:underline"
              >{t.today}</button>
            )}
          </div>
        </div>
        <ExportButton onExport={handleExport} />
      </div>

      {!isToday && !canEdit && (
        <div className="bg-gray-50 border border-gray-200 text-gray-600 rounded-lg px-4 py-3 text-sm mb-5">
          {t.close_readOnly}
        </div>
      )}

      {!isToday && canEdit && (
        <div className="bg-blue-50 border border-blue-200 text-blue-700 rounded-lg px-4 py-3 text-sm mb-5">
          {role === 'owner' && daysAgo > 1
            ? t.close_pastOwner
            : t.close_prevDay}
        </div>
      )}

      {submitted && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm mb-5">
          {t.close_submitted}
        </div>
      )}

      <EndOfDayCheck t={t} date={selectedDate} isOwner={role === 'owner'} />
      <VoidedToday t={t} date={selectedDate} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.close_slips}</p>
          <p className="text-2xl font-bold">{todaySlips.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.close_services}</p>
          <p className="text-2xl font-bold text-pink-700">{fmt(totalServiceRevenue)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.close_taxHst}</p>
          <p className="text-2xl font-bold text-gray-700">{fmt(totalTax)}</p>
          {totalSurcharge !== 0 && (
            <p className="text-xs text-gray-400 mt-0.5">
              {totalSurcharge > 0 ? `+${fmt(totalSurcharge)} ${t.close_surcharge}` : `${fmt(totalSurcharge)} ${t.close_cashDisc}`}
            </p>
          )}
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">{t.close_tips}</p>
          <p className="text-2xl font-bold text-gray-700">{fmt(totalTips)}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>

        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-3 text-sm mb-5 font-medium">
          {t.close_beforeFloat} <span className="font-bold">${tillFloat.toFixed(0)}</span> {t.close_backInTill}
        </div>

        {/* ── Cash Adjustments ── */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
            <h2 className="font-semibold text-gray-800 text-sm">{t.close_cashAdj}</h2>
            <p className="text-xs text-gray-400 mt-0.5">{t.close_cashAdjHint}</p>
          </div>
          <div className="px-5 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600">{t.close_cashCollected}</span>
              <span className="font-medium text-gray-800">{fmt(expected.cash)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-600">{t.close_cashTipsPaid}</span>
              <span className="font-medium text-gray-800">− {fmt(totalCashTips)}</span>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <label className="text-sm text-gray-600 shrink-0">{t.close_cashExpenses}</label>
                <div className="flex items-center gap-1.5">
                  <span className="text-gray-400 text-sm">−</span>
                  <input
                    type="number" step="0.01" min="0" placeholder="0.00"
                    value={cashExpenses}
                    onChange={e => setCashExpenses(e.target.value)}
                    disabled={!canEdit}
                    className="w-28 border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50 disabled:text-gray-500"
                  />
                </div>
              </div>
              {(canEdit || cashExpensesNotes) && (
                <input
                  type="text"
                  placeholder={t.close_expenseNotes}
                  value={cashExpensesNotes}
                  onChange={e => setCashExpensesNotes(e.target.value)}
                  disabled={!canEdit}
                  className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50 disabled:text-gray-500"
                />
              )}
            </div>
            <div className="flex items-center justify-between text-sm font-semibold border-t border-gray-100 pt-3">
              <span className="text-gray-700">{t.close_expectedEnv}</span>
              <span className="text-pink-700">{fmt(Math.max(expectedCashNet, 0))}</span>
            </div>
          </div>
        </div>

        {/* ── Clover Batch Summary ── */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
            <h2 className="font-semibold text-gray-800 text-sm">{t.close_cloverTitle}</h2>
            <p className="text-xs text-gray-400 mt-0.5">{t.close_cloverHint}</p>
          </div>
          <div className="px-5 py-4 grid grid-cols-2 gap-3">
            {[
              { key: 'tips',    label: 'Tips',    hint: 'Total card tips on Clover report' },
              { key: 'visa',    label: 'VISA',    hint: 'VISA total → goes to Credit' },
              { key: 'mc',      label: 'MC',      hint: 'Mastercard total → goes to Credit' },
              { key: 'amex',    label: 'AMEX',    hint: 'American Express total → goes to Credit' },
              { key: 'interac', label: 'Interac', hint: 'Interac total → goes to Debit' },
            ].map(({ key, label, hint }) => (
              <div key={key}>
                <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                <input
                  type="number" step="0.01" min="0" placeholder="0.00"
                  value={clover[key]}
                  onChange={e => setClover(c => ({ ...c, [key]: e.target.value }))}
                  disabled={!canEdit}
                  title={hint}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50 disabled:text-gray-500"
                />
              </div>
            ))}
          </div>
          {(hasCloverCredit || hasCloverDebit) && (
            <div className="px-5 pb-4 flex flex-col gap-1 text-xs text-gray-500">
              {hasCloverCredit && <span className="text-blue-600">Credit auto-filled: VISA {clover.visa || '0'} + MC {clover.mc || '0'}{parseFloat(clover.amex) > 0 ? ` + AMEX ${clover.amex}` : ''} = <strong>{fmt(cloverCreditAmt)}</strong></span>}
              {hasCloverDebit  && <span className="text-blue-600">Debit auto-filled: Interac = <strong>{fmt(cloverDebitAmt)}</strong></span>}
            </div>
          )}
        </div>

        {/* ── Reconciliation table ── */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
          <div className="grid grid-cols-4 text-xs font-semibold text-gray-500 uppercase px-5 py-3 border-b border-gray-100 bg-gray-50">
            <span>{t.close_method}</span>
            <span className="text-right">{t.close_expected}</span>
            <span className="text-right">{t.close_actual}</span>
            <span className="text-right">{t.close_variance}</span>
          </div>
          {METHODS.map(({ key, labelKey, tooltip }) => {
            const v   = variance(key)
            const exp = key === 'cash' ? expectedCashNet : expected[key]
            const count = txCounts[key]
            return (
              <div key={key} className="grid grid-cols-4 items-center px-5 py-3 border-b border-gray-100 last:border-0">
                <div>
                  <div className="flex items-center text-sm font-medium text-gray-700">
                    {t[labelKey]}
                    {tooltip && <Tooltip text={tooltip} />}
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">{count} {count !== 1 ? t.close_transactions : t.close_transaction}</div>
                </div>
                <span className="text-sm text-right text-gray-600">{fmt(exp)}</span>
                <div className="flex justify-end">
                  {(key === 'credit' && hasCloverCredit) || (key === 'debit' && hasCloverDebit)
                    ? <span className="w-24 text-sm text-right text-blue-600 font-medium py-1 px-2">{fmt(effectiveActual(key))}</span>
                    : <input
                        type="number" step="0.01" min="0" placeholder="0.00"
                        value={actual[key]}
                        onChange={e => setActual(a => ({ ...a, [key]: e.target.value }))}
                        disabled={!canEdit}
                        className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50 disabled:text-gray-500"
                      />
                  }
                </div>
                <span className={`text-sm text-right font-medium ${v === 0 ? 'text-gray-400' : v > 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {v > 0 ? '+' : ''}{fmt(v)}
                </span>
              </div>
            )
          })}
          <div className="grid grid-cols-4 items-center px-5 py-3 bg-gray-50 font-semibold text-sm border-t border-gray-200">
            <span>{t.close_total}</span>
            <span className="text-right">{fmt(totalExpected)}</span>
            <span className="text-right">{fmt(totalActual)}</span>
            <span className={`text-right ${totalVariance === 0 ? 'text-gray-400' : 'text-red-600'}`}>
              {totalVariance > 0 ? '+' : ''}{fmt(totalVariance)}
            </span>
          </div>
        </div>

        <StaffBreakdown slips={todaySlips} />

        <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
          <label className="block text-sm font-medium text-gray-700 mb-1">{t.close_notes}</label>
          <textarea
            rows={2} value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder={t.close_notesHint}
            disabled={!canEdit}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none disabled:bg-gray-50 disabled:text-gray-500"
          />
        </div>

        {saveError && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm mb-2">
            <p className="font-medium mb-0.5">{t.close_saveFailed}</p>
            <p className="text-xs">{saveError}</p>
          </div>
        )}

        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-3 text-sm font-medium hover:bg-pink-700 disabled:opacity-60"
          >
            <Lock size={16} />
            {saving ? t.close_saving : submitted ? t.close_update : t.close_submit}
          </button>
        )}
      </form>
    </div>
  )
}
