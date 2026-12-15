import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import EndOfDayCheck from '../components/EndOfDayCheck.jsx'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { Lock, ChevronDown, ChevronUp, CalendarDays } from 'lucide-react'
import CloseCalendar from '../components/CloseCalendar.jsx'
import UnclosedDays from '../components/UnclosedDays.jsx'
import { useCloseStatus } from '../hooks/useCloseStatus.js'
import ExportButton from '../components/ExportButton.jsx'
import VoidedToday from '../components/VoidedToday.jsx'
import { downloadDailyClose } from '../utils/dailyCloseExport.js'
import { DC } from '../utils/dailyCloseStrings.js'
import { cashPlan, cardCheck, cleanExpenseLines, expenseTotal, etransferTotal, countTotal, closeBlockers, cleanCashMode, DENOMS } from '../utils/dailyCloseCalc.mjs'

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


const inputCls = 'border border-gray-300 rounded-lg px-3 py-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50 disabled:text-gray-500'
const sum = (arr, f) => arr.reduce((s, x) => s + (f(x) || 0), 0)
const r2 = n => Math.round((Number(n) || 0) * 100) / 100

function Row({ label, value, bold, minus }) {
  return (
    <div className={`flex items-center justify-between text-sm ${bold ? 'font-semibold border-t border-gray-100 pt-2' : ''}`}>
      <span className="text-gray-600">{label}</span>
      <span className={bold ? 'text-gray-900' : 'font-medium text-gray-800'}>{minus ? '− ' : ''}{fmt(value)}</span>
    </div>
  )
}

function Diff({ v, d }) {
  if (v === 0) return <span className="text-xs font-medium text-green-600">✓ {d.matches}</span>
  return <span className="text-xs font-semibold text-red-600">{v > 0 ? d.over : d.short} {fmt(Math.abs(v))}</span>
}

function CashCounter({ d, onUse, onClose }) {
  const [counts, setCounts] = useState({})
  const total = countTotal(counts)
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <h3 className="font-semibold text-gray-900 mb-3">{d.countTitle}</h3>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 max-h-[60vh] overflow-y-auto">
          {DENOMS.map(v => (
            <label key={v} className="flex items-center justify-between gap-2 text-sm text-gray-700">
              <span className="w-12">{v >= 1 ? `$${v}` : `${Math.round(v * 100)}¢`}</span>
              <input type="number" min="0" step="1" inputMode="numeric" value={counts[v] ?? ''}
                onChange={e => setCounts(c => ({ ...c, [v]: e.target.value }))} className={`${inputCls} w-20`} />
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between font-semibold mt-4 mb-3"><span>{d.total}</span><span>{fmt(total)}</span></div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 border border-gray-300 rounded-lg py-2.5 text-sm text-gray-700">{d.cancel}</button>
          <button type="button" onClick={() => onUse(total)} className="flex-1 bg-pink-600 text-white rounded-lg py-2.5 text-sm font-medium">{d.useTotal}</button>
        </div>
      </div>
    </div>
  )
}

export default function DailyClose() {
  const { user, role } = useAuth()
  const { t, lang } = useLanguage()
  const d = DC[lang]
  const [searchParams] = useSearchParams()

  const [selectedDate, setSelectedDate] = useState(() => {
    const p = searchParams.get('date')
    return (p && p <= TODAY) ? p : TODAY
  })
  const isToday    = selectedDate === TODAY
  const daysAgo    = Math.round((new Date(TODAY + 'T12:00:00') - new Date(selectedDate + 'T12:00:00')) / 86400000)
  const canEdit    = daysAgo <= 1 || role === 'owner'

  const closeIssues = useCloseStatus(true)
  const [calOpen, setCalOpen] = useState(false)
  const [todaySlips,  setTodaySlips]  = useState([])
  const [tillFloat,   setTillFloat]   = useState(150)
  const [cashMode,    setCashMode]    = useState('envelope')
  const [loading,     setLoading]     = useState(true)

  const [counted,       setCounted]       = useState('')
  const [expenseLines,  setExpenseLines]  = useState([{ note: '', amount: '' }])
  const [clover,        setClover]        = useState({ tips: '', visa: '', mc: '', amex: '', interac: '' })
  const [etChecked,     setEtChecked]     = useState([])
  const [notes,         setNotes]         = useState('')
  const [submitted,     setSubmitted]     = useState(false)
  const [saveError,     setSaveError]     = useState('')
  const [saving,        setSaving]        = useState(false)
  const [salesOpen,     setSalesOpen]     = useState(false)
  const [counterOpen,   setCounterOpen]   = useState(false)

  useEffect(() => {
    setLoading(true)
    setCounted(''); setExpenseLines([{ note: '', amount: '' }]); setClover({ tips: '', visa: '', mc: '', amex: '', interac: '' })
    setEtChecked([]); setNotes(''); setSubmitted(false); setSaveError('')
    async function load() {
      const [slips, existing, settings] = await Promise.all([
        db.getSlipsByDate(selectedDate),
        db.getClose(selectedDate),
        db.getSettings(),
      ])
      const live = slips.filter(s => !s.is_voided)
      setTillFloat(Number(settings.till_float ?? 150))
      let mode = cleanCashMode(settings.close_cash_mode)
      setTodaySlips(live)
      if (existing) {
        mode = existing.cash_mode ? cleanCashMode(existing.cash_mode) : 'envelope'
        setCounted(existing.cash_counted != null ? String(existing.cash_counted) : String(existing.actual_cash ?? ''))
        const lines = Array.isArray(existing.cash_expense_lines) && existing.cash_expense_lines.length
          ? existing.cash_expense_lines.map(l => ({ note: l.note ?? '', amount: String(l.amount ?? '') }))
          : (existing.cash_expenses > 0 ? [{ note: existing.cash_expenses_notes ?? '', amount: String(existing.cash_expenses) }] : [])
        setExpenseLines(lines.length ? lines : [{ note: '', amount: '' }])
        setClover({
          tips:    existing.clover_tips    != null ? String(existing.clover_tips)    : '',
          visa:    existing.clover_visa    != null ? String(existing.clover_visa)    : '',
          mc:      existing.clover_mc      != null ? String(existing.clover_mc)      : '',
          amex:    existing.clover_amex    != null ? String(existing.clover_amex)    : '',
          interac: existing.clover_interac != null ? String(existing.clover_interac) : '',
        })
        const etSlips = live.filter(s => (s.payment_etransfer || 0) > 0)
        if (Array.isArray(existing.etransfer_checked)) setEtChecked(existing.etransfer_checked)
        else if (r2(existing.actual_etransfer) === r2(sum(etSlips, s => s.payment_etransfer))) setEtChecked(etSlips.map(s => s.id))
        setNotes(existing.notes ?? '')
        setSubmitted(true)
      }
      setCashMode(mode)
      setLoading(false)
    }
    load()
  }, [selectedDate])

  const expected = useMemo(() => ({
    cash:      r2(sum(todaySlips, s => s.payment_cash)),
    credit:    r2(sum(todaySlips, s => s.payment_credit)),
    debit:     r2(sum(todaySlips, s => s.payment_debit)),
    etransfer: r2(sum(todaySlips, s => s.payment_etransfer)),
    gift_card: r2(sum(todaySlips, s => s.payment_gift_card)),
  }), [todaySlips])

  const totalServiceRevenue = sum(todaySlips, s => s.subtotal)
  const totalDiscounts = sum(todaySlips, s => s.discount_amount)
  const totalTax       = sum(todaySlips, s => s.tax_amount)
  const totalSurcharge = sum(todaySlips, s => s.surcharge_amount)
  const totalCashTips  = sum(todaySlips, s => sum(s.tips || [], x => x.cash_tip))
  const totalCardTips  = sum(todaySlips, s => sum(s.tips || [], x => x.card_tip))
  const totalTips      = totalCashTips + totalCardTips
  const giftSold       = sum(todaySlips, s => sum(s.gift_card_sales || [], g => g.amount))

  const expenseTotalAmt = expenseTotal(expenseLines)
  const cash = cashPlan({ cashIn: expected.cash, tipsPaid: totalCashTips, expenses: expenseTotalAmt, float: tillFloat, mode: cashMode, counted })
  const card = cardCheck({ expected, typed: clover })

  const etSlips = todaySlips.filter(s => (s.payment_etransfer || 0) > 0)
  const etTicked = etransferTotal(etSlips, etChecked)
  const etDiff = r2(etTicked - expected.etransfer)

  const blockers = closeBlockers({ cash, card, expected, etransferDiff: etDiff, note: notes })
  const anyDiff = cash.variance !== 0 || (card.creditEntered && card.creditDiff !== 0) || (card.debitEntered && card.debitDiff !== 0) || etDiff !== 0
  const ready = blockers.length === 0

  const totalExpected = r2(cash.shouldEnvelope + expected.credit + expected.debit + expected.etransfer + expected.gift_card)
  const totalActual   = r2((cash.entered ? cash.envelope : 0) + card.credit + card.debit + etTicked + expected.gift_card)
  const totalVariance = r2(cash.variance + (card.creditEntered ? card.creditDiff : 0) + (card.debitEntered ? card.debitDiff : 0) + etDiff)

  const hint = (() => {
    if (!card.crossHint) return null
    const wantsDebit = card.creditDiff > 0 // credit is higher on the machine, so the POS put it under debit
    const match = todaySlips.find(s => r2(wantsDebit ? s.payment_debit : s.payment_credit) === card.crossHint)
    return { x: fmt(card.crossHint), as: wantsDebit ? d.asDebit : d.asCredit, who: match ? (match.clientName || 'Walk-in') : '' }
  })()

  const setLine = (i, patch) => setExpenseLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l))
  const toggleEt = id => setEtChecked(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id])

  async function handleSubmit(e) {
    e.preventDefault()
    if (!ready) return
    setSaveError('')
    setSaving(true)
    const lines = cleanExpenseLines(expenseLines)
    const data = {
      date:               selectedDate,
      expected_cash:       expected.cash,
      expected_credit:     expected.credit,
      expected_debit:      expected.debit,
      expected_etransfer:  expected.etransfer,
      expected_gift_card:  expected.gift_card,
      actual_cash:         cash.envelope,
      actual_credit:       card.credit,
      actual_debit:        card.debit,
      actual_etransfer:    etTicked,
      actual_gift_card:    expected.gift_card,
      variance_cash:       cash.variance,
      variance_credit:     card.creditEntered ? card.creditDiff : 0,
      variance_debit:      card.debitEntered ? card.debitDiff : 0,
      variance_etransfer:  etDiff,
      variance_gift_card:  0,
      closed_by:            user.id,
      closed_at:            new Date().toISOString(),
      notes:                notes || null,
      cash_expenses:        expenseTotalAmt,
      cash_expenses_notes:  lines.map(l => `${l.note || '—'} ${fmt(l.amount)}`).join('; ') || null,
      cash_expense_lines:   lines,
      cash_counted:         cash.entered ? Number(counted) || 0 : null,
      cash_mode:            cashMode,
      etransfer_checked:    etChecked,
      clover_tips:          parseFloat(clover.tips)    || null,
      clover_visa:          parseFloat(clover.visa)    || null,
      clover_mc:            parseFloat(clover.mc)      || null,
      clover_amex:          parseFloat(clover.amex)    || null,
      clover_interac:       parseFloat(clover.interac) || null,
    }
    try {
      await db.upsertClose(data)
      setSubmitted(true)
      window.dispatchEvent(new Event('daily-close-changed')) // refresh the red badge / calendar dots
    } catch (err) {
      setSaveError(err.message || 'Failed to save — check your connection and try again')
    } finally {
      setSaving(false)
    }
  }

  async function handleExport() {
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
    const staffTotalServices  = staffRows.reduce((s, x) => s + x.services, 0)
    const staffTotalCashTips  = staffRows.reduce((s, x) => s + x.cash_tips, 0)
    const staffTotalCardTips  = staffRows.reduce((s, x) => s + x.card_tips, 0)

    const slipRows = todaySlips
      .filter(sl => !sl.is_voided)
      .map(sl => {
        const techNames  = [...new Set((sl.line_items ?? []).map(li => li.techName).filter(Boolean))].join(', ')
        const svcNames   = (sl.line_items ?? []).map(li => li.serviceName).filter(Boolean).join(', ')
        const tipsTotal  = (sl.tips ?? []).reduce((s, x) => s + (x.cash_tip || 0) + (x.card_tip || 0), 0)
        const grandTotal = parseFloat(((sl.total || 0) + tipsTotal).toFixed(2))
        return [
          sl.date, sl.clientName ?? 'Walk-in', techNames, svcNames,
          sl.subtotal || 0, sl.discount_amount || 0, sl.tax_amount || 0, sl.surcharge_amount || 0, sl.total || 0,
          tipsTotal, grandTotal,
          sl.payment_cash || 0, sl.payment_credit || 0, sl.payment_debit || 0, sl.payment_etransfer || 0, sl.payment_gift_card || 0,
          sl.gift_card_number || '', sl.notes || '',
        ]
      })

    const rows = [
      { key: 'cash', label: t.close_cash, exp: cash.shouldEnvelope, act: cash.entered ? cash.envelope : 0, v: cash.variance },
      { key: 'credit', label: t.close_credit, exp: expected.credit, act: card.credit, v: card.creditEntered ? card.creditDiff : 0 },
      { key: 'debit', label: t.close_debit, exp: expected.debit, act: card.debit, v: card.debitEntered ? card.debitDiff : 0 },
      { key: 'etransfer', label: t.close_eTransfer, exp: expected.etransfer, act: etTicked, v: etDiff },
      { key: 'gift_card', label: t.close_giftCard, exp: expected.gift_card, act: expected.gift_card, v: 0 },
    ]
    try {
      await downloadDailyClose({
        date: selectedDate,
        slipCount: todaySlips.length,
        revenue: { services: totalServiceRevenue, tax: totalTax, surcharge: totalSurcharge, tips: totalTips, total: totalExpected },
        recon: rows.map(r => ({ label: r.label, expected: r.exp, actual: r.act, variance: r.v })),
        reconTotal: { expected: totalExpected, actual: totalActual, variance: totalVariance },
        cash: { tipsPaid: -totalCashTips, expenses: expenseTotalAmt > 0 ? -expenseTotalAmt : 0, expenseNotes: cleanExpenseLines(expenseLines).map(l => `${l.note || '—'} ${fmt(l.amount)}`).join('; '), envelope: Math.max(cash.shouldEnvelope, 0) },
        staff: staffRows,
        staffTotal: { services: staffTotalServices, cash_tips: staffTotalCashTips, card_tips: staffTotalCardTips },
        notes,
        dayDetail: ['DAY DETAIL', totalServiceRevenue, totalTax, totalCardTips, totalSurcharge, totalExpected, card.credit, card.debit, etTicked, expected.gift_card, cash.entered ? cash.envelope : 0, totalActual, totalVariance],
        slipRows,
      })
    } catch (err) {
      setSaveError(err?.message || 'Export failed')
    }
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  const stepCls = 'bg-white rounded-xl border border-gray-200 overflow-hidden mb-5'
  const headCls = 'px-5 py-3 border-b border-gray-100 bg-gray-50 font-semibold text-gray-800 text-sm'
  const brandBoxes = [
    { key: 'interac', label: d.interac }, { key: 'visa', label: d.visa }, { key: 'mc', label: d.mc }, { key: 'amex', label: d.amex }, { key: 'tips', label: d.tipsBox },
  ]

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.close_title}</h1>
          <div className="flex items-center gap-1 mt-1">
            <button onClick={() => setSelectedDate(x => addDays(x, -1))} className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none">&lsaquo;</button>
            <div className="relative">
              <button type="button" onClick={() => setCalOpen(o => !o)} aria-haspopup="dialog" aria-expanded={calOpen}
                className="flex items-center gap-1.5 text-sm text-gray-700 font-medium px-2 py-1 rounded-lg hover:bg-gray-100">
                <CalendarDays size={14} className="text-gray-400" /> {selectedDate}
                {closeIssues.map.get(selectedDate) && <span className={`w-2 h-2 rounded-full ${closeIssues.map.get(selectedDate) === 'red' ? 'bg-red-500' : 'bg-amber-400'}`} />}
              </button>
              {calOpen && (
                <CloseCalendar value={selectedDate} today={TODAY} status={closeIssues.map} t={t}
                  onPick={setSelectedDate} onClose={() => setCalOpen(false)} />
              )}
            </div>
            <button onClick={() => setSelectedDate(x => addDays(x, 1))} disabled={isToday} className="p-1 hover:bg-gray-100 rounded text-gray-500 text-xl leading-none disabled:opacity-30">&rsaquo;</button>
            {!isToday && <button onClick={() => setSelectedDate(TODAY)} className="ml-2 text-xs text-pink-600 hover:underline">{t.today}</button>}
          </div>
        </div>
        <ExportButton onExport={handleExport} />
      </div>

      <UnclosedDays days={closeIssues.red.filter(x => x !== selectedDate)} t={t} onPick={setSelectedDate}
        ownerOnlyBefore={role === 'owner' ? null : addDays(TODAY, -1)} />
      <UnclosedDays variance days={closeIssues.large.filter(x => x !== selectedDate)} t={t} onPick={setSelectedDate} />

      {!isToday && !canEdit && <div className="bg-gray-50 border border-gray-200 text-gray-600 rounded-lg px-4 py-3 text-sm mb-5">{t.close_readOnly}</div>}
      {!isToday && canEdit && (
        <div className="bg-blue-50 border border-blue-200 text-blue-700 rounded-lg px-4 py-3 text-sm mb-5">
          {role === 'owner' && daysAgo > 1 ? t.close_pastOwner : t.close_prevDay}
        </div>
      )}
      {submitted && <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm mb-5">{t.close_submitted}</div>}

      <EndOfDayCheck t={t} date={selectedDate} isOwner={role === 'owner'} />
      <VoidedToday t={t} date={selectedDate} />

      <form onSubmit={handleSubmit} className="grid lg:grid-cols-[1fr_20rem] gap-5 items-start">
        <div>
          {/* Today's sales: collapsed */}
          <div className={stepCls}>
            <button type="button" onClick={() => setSalesOpen(o => !o)} className="w-full flex items-center justify-between px-5 py-3 text-left">
              <div>
                <div className="font-semibold text-gray-800 text-sm">{d.salesTitle}</div>
                <div className="text-xs text-gray-500">{todaySlips.length} {d.slips.toLowerCase()} · {fmt(totalServiceRevenue - totalDiscounts)} · {d.cardTips.toLowerCase()} {fmt(totalCardTips)}</div>
              </div>
              {salesOpen ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
            </button>
            {salesOpen && (
              <div className="px-5 pb-4 flex flex-col gap-2 border-t border-gray-100 pt-3">
                <p className="text-xs text-gray-400">{d.salesHint}</p>
                <Row label={d.services} value={totalServiceRevenue} />
                <Row label={d.discounts} value={totalDiscounts} minus />
                <Row label={d.netServices} value={totalServiceRevenue - totalDiscounts} bold />
                <Row label={d.tax} value={totalTax} />
                <Row label={d.cardTips} value={totalCardTips} />
                <Row label={d.cashTips} value={totalCashTips} />
                {giftSold > 0 && <Row label={d.giftSold} value={giftSold} />}
                {expected.gift_card > 0 && <Row label={d.giftUsed} value={expected.gift_card} />}
                <div className="mt-2"><StaffBreakdown slips={todaySlips} /></div>
              </div>
            )}
          </div>

          {/* 1: cash */}
          <div className={stepCls}>
            <div className={headCls}>{d.step1}</div>
            <div className="px-5 py-4 flex flex-col gap-3">
              <Row label={d.cashIn} value={expected.cash} />
              <Row label={d.tipsPaid} value={totalCashTips} minus />
              <div>
                <p className="text-sm font-medium text-gray-700 mb-1">{d.expensesTitle}</p>
                <p className="text-xs text-gray-400 mb-2">{d.expenseHint}</p>
                <div className="flex flex-col gap-2">
                  {expenseLines.map((l, i) => (
                    <div key={i} className="flex gap-2">
                      <input type="text" placeholder={d.expenseNote} value={l.note} disabled={!canEdit} onChange={e => setLine(i, { note: e.target.value })}
                        className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-50" />
                      <input type="number" step="0.01" min="0" inputMode="decimal" placeholder="0.00" value={l.amount} disabled={!canEdit}
                        onChange={e => setLine(i, { amount: e.target.value })} className={`${inputCls} w-28`} />
                    </div>
                  ))}
                </div>
                {canEdit && <button type="button" onClick={() => setExpenseLines(ls => [...ls, { note: '', amount: '' }])} className="text-xs text-pink-600 mt-2 hover:underline">{d.addExpense}</button>}
              </div>
              <div className="flex items-center justify-between text-sm font-semibold border-t border-gray-100 pt-3">
                <span className="text-gray-700">{cashMode === 'drawer' ? d.shouldDrawer : d.shouldEnvelope}</span>
                <span className="text-pink-700">{fmt(cash.shouldCount)}</span>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{cashMode === 'drawer' ? d.countDrawer : d.countEnvelope}</label>
                <div className="flex items-center gap-2">
                  <input type="number" step="0.01" min="0" inputMode="decimal" placeholder="0.00" value={counted} disabled={!canEdit}
                    onChange={e => setCounted(e.target.value)} className={`${inputCls} w-40 text-lg`} />
                  {canEdit && <button type="button" onClick={() => setCounterOpen(true)} className="text-sm text-pink-600 hover:underline">{d.countByBills}</button>}
                  {cash.entered && <Diff v={cash.variance} d={d} />}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-3"><p className="text-xs text-gray-500">{d.leave}</p><p className="text-lg font-bold text-gray-800">{fmt(cash.leaveInTill)}</p></div>
                <div className="rounded-lg bg-pink-50 border border-pink-200 px-4 py-3"><p className="text-xs text-pink-700">{d.deposit}</p><p className="text-lg font-bold text-pink-700">{fmt(cash.deposit)}</p></div>
              </div>
            </div>
          </div>

          {/* 2: card machine */}
          <div className={stepCls}>
            <div className={headCls}>{d.step2}</div>
            <div className="px-5 py-4 flex flex-col gap-3">
              <p className="text-xs text-gray-500">{d.printHint}</p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-2"><p className="text-xs text-gray-500">{d.expectedDebit}</p><p className="font-bold">{fmt(expected.debit)}</p></div>
                <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-2"><p className="text-xs text-gray-500">{d.expectedCredit}</p><p className="font-bold">{fmt(expected.credit)}</p></div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {brandBoxes.map(({ key, label }) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                    <input type="number" step="0.01" min="0" inputMode="decimal" placeholder="0.00" value={clover[key]} disabled={!canEdit}
                      onChange={e => setClover(c => ({ ...c, [key]: e.target.value }))} className={`${inputCls} w-full`} />
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-1 text-sm border-t border-gray-100 pt-3">
                <div className="flex items-center justify-between"><span className="text-gray-600">INTERAC</span><span className="flex items-center gap-2">{fmt(card.debit)} {card.debitEntered && <Diff v={card.debitDiff} d={d} />}</span></div>
                <div className="flex items-center justify-between"><span className="text-gray-600">VISA + MC + AMEX</span><span className="flex items-center gap-2">{fmt(card.credit)} {card.creditEntered && <Diff v={card.creditDiff} d={d} />}</span></div>
                <div className="flex items-center justify-between font-semibold"><span>{d.allCards}</span><span>{fmt(card.total)} / {fmt(card.expectedTotal)}</span></div>
              </div>
              {hint && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 text-xs">
                  {d.cross.replace('{x}', hint.x).replace('{as}', hint.as)}{hint.who ? d.crossSlip.replace('{who}', hint.who) : ''}
                </div>
              )}
              {clover.tips !== '' && r2(parseFloat(clover.tips) || 0) !== r2(totalCardTips) && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 text-xs">{d.tipsCheck.replace('{x}', fmt(totalCardTips))}</div>
              )}
            </div>
          </div>

          {/* 3: other payments */}
          {(expected.etransfer > 0 || expected.gift_card > 0) && (
            <div className={stepCls}>
              <div className={headCls}>{d.step3}</div>
              <div className="px-5 py-4 flex flex-col gap-3">
                {expected.etransfer > 0 && (
                  <div>
                    <p className="text-sm font-medium text-gray-700 mb-2">{d.etTitle}</p>
                    <div className="flex flex-col gap-1">
                      {etSlips.map(s => (
                        <label key={s.id} className="flex items-center gap-3 text-sm py-1.5 px-2 rounded-lg hover:bg-gray-50">
                          <input type="checkbox" className="w-5 h-5 accent-pink-600" checked={etChecked.includes(s.id)} disabled={!canEdit} onChange={() => toggleEt(s.id)} />
                          <span className="flex-1 text-gray-700">{s.clientName || 'Walk-in'}</span>
                          <span className="font-medium">{fmt(s.payment_etransfer)}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-sm mt-2"><span className="text-gray-600">{d.etSeen}: {fmt(etTicked)} / {fmt(expected.etransfer)}</span><Diff v={etDiff} d={d} /></div>
                  </div>
                )}
                {expected.gift_card > 0 && <Row label={d.giftAuto} value={expected.gift_card} />}
              </div>
            </div>
          )}

          {/* 4: notes */}
          <div className={stepCls}>
            <div className={headCls}>{d.step4}</div>
            <div className="px-5 py-4">
              {anyDiff && !notes.trim() && <p className="text-xs text-red-600 mb-2">{d.notesNeed}</p>}
              <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t.close_notesHint} disabled={!canEdit}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none disabled:bg-gray-50 disabled:text-gray-500" />
            </div>
          </div>
        </div>

        {/* Close summary */}
        <aside className="lg:sticky lg:top-4">
          <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col gap-3">
            <h2 className="font-semibold text-gray-800 text-sm">{d.summary}</h2>
            <div className={`rounded-lg px-3 py-2 text-sm font-medium ${ready ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-800'}`}>
              {ready ? `✓ ${d.ready}` : d.notReady}
            </div>
            {!ready && (
              <ul className="text-sm text-gray-600 list-disc pl-5">
                {blockers.map(k => <li key={k}>{d['need_' + k]}</li>)}
              </ul>
            )}
            <div className="flex flex-col gap-1.5 text-sm border-t border-gray-100 pt-3">
              <div className="flex justify-between"><span className="text-gray-600">{d.sumCash}</span><span>{fmt(cash.shouldEnvelope)}</span></div>
              <div className="flex justify-between"><span className="text-gray-600">{d.sumCards}</span><span>{fmt(card.expectedTotal)}</span></div>
              {expected.etransfer > 0 && <div className="flex justify-between"><span className="text-gray-600">{d.sumEt}</span><span>{fmt(expected.etransfer)}</span></div>}
              {expected.gift_card > 0 && <div className="flex justify-between"><span className="text-gray-600">{d.sumGift}</span><span>{fmt(expected.gift_card)}</span></div>}
              <div className="flex justify-between font-semibold border-t border-gray-100 pt-1.5"><span>{d.total}</span><span>{fmt(totalExpected)}</span></div>
              <div className="flex justify-between font-semibold"><span>{d.diff}</span><span className={totalVariance === 0 ? 'text-gray-400' : 'text-red-600'}>{totalVariance > 0 ? '+' : ''}{fmt(totalVariance)}</span></div>
            </div>
            {saveError && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-xs">
                <p className="font-medium mb-0.5">{t.close_saveFailed}</p><p>{saveError}</p>
              </div>
            )}
            {canEdit && (
              <button type="submit" disabled={saving || !ready}
                className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-3 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
                <Lock size={16} />
                {saving ? t.close_saving : submitted ? d.update : d.close}
              </button>
            )}
          </div>
        </aside>
      </form>
      {counterOpen && <CashCounter d={d} onClose={() => setCounterOpen(false)} onUse={v => { setCounted(String(v)); setCounterOpen(false) }} />}
    </div>
  )
}
