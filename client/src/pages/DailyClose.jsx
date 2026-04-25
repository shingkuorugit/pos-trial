import { useState, useMemo, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { fmt } from '../utils/calculations.js'
import { Lock, Download } from 'lucide-react'
import * as XLSX from 'xlsx'

function StaffBreakdown({ slips }) {
  const byTech = useMemo(() => {
    const map = {}
    slips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!map[li.techId]) map[li.techId] = { name: li.techName, revenue: 0, cash_tips: 0, card_tips: 0 }
        map[li.techId].revenue += li.commission_base || 0
      })
      slip.tips?.forEach(tip => {
        if (!map[tip.techId]) map[tip.techId] = { name: tip.techName, revenue: 0, cash_tips: 0, card_tips: 0 }
        map[tip.techId].cash_tips += tip.cash_tip || 0
        map[tip.techId].card_tips += tip.card_tip || 0
      })
    })
    return Object.values(map).sort((a, b) => a.name.localeCompare(b.name))
  }, [slips])

  if (byTech.length === 0) return null

  const totalRevenue  = byTech.reduce((s, t) => s + t.revenue, 0)
  const totalCashTips = byTech.reduce((s, t) => s + t.cash_tips, 0)
  const totalCardTips = byTech.reduce((s, t) => s + t.card_tips, 0)

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
      <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
        <h2 className="font-semibold text-gray-800 text-sm">Staff Summary</h2>
        <p className="text-xs text-gray-400 mt-0.5">Service revenue and tips earned today</p>
      </div>
      <div className="grid grid-cols-4 text-xs font-semibold text-gray-500 uppercase px-5 py-2 border-b border-gray-100">
        <span>Tech</span>
        <span className="text-right">Revenue</span>
        <span className="text-right">Cash Tips</span>
        <span className="text-right">Card Tips</span>
      </div>
      {byTech.map(tech => (
        <div key={tech.name} className="grid grid-cols-4 items-center px-5 py-3 border-b border-gray-100 last:border-0 text-sm">
          <span className="font-medium text-gray-800">{tech.name}</span>
          <span className="text-right text-gray-700">{fmt(tech.revenue)}</span>
          <span className="text-right text-gray-600">{tech.cash_tips > 0 ? fmt(tech.cash_tips) : '—'}</span>
          <span className="text-right text-gray-600">{tech.card_tips > 0 ? fmt(tech.card_tips) : '—'}</span>
        </div>
      ))}
      <div className="grid grid-cols-4 items-center px-5 py-3 bg-gray-50 font-semibold text-sm border-t border-gray-200">
        <span>Total</span>
        <span className="text-right">{fmt(totalRevenue)}</span>
        <span className="text-right">{fmt(totalCashTips)}</span>
        <span className="text-right">{fmt(totalCardTips)}</span>
      </div>
    </div>
  )
}

function localToday() {
  const d = new Date()
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

const TODAY = localToday()

const METHODS = [
  { key: 'cash',      label: 'Cash' },
  { key: 'credit',    label: 'Credit' },
  { key: 'debit',     label: 'Debit' },
  { key: 'gift_card', label: 'Gift Card' },
]

export default function DailyClose() {
  const { user } = useAuth()

  const [todaySlips, setTodaySlips] = useState([])
  const [loading,    setLoading]    = useState(true)

  const [actual,    setActual]    = useState({ cash: '', credit: '', debit: '', gift_card: '' })
  const [notes,     setNotes]     = useState('')
  const [submitted, setSubmitted] = useState(false)

  useEffect(() => {
    async function load() {
      const [slips, existingClose] = await Promise.all([
        db.getSlipsByDate(TODAY),
        db.getClose(TODAY),
      ])
      setTodaySlips(slips.filter(s => !s.is_voided))
      if (existingClose) {
        setActual({
          cash:      String(existingClose.actual_cash),
          credit:    String(existingClose.actual_credit),
          debit:     String(existingClose.actual_debit),
          gift_card: String(existingClose.actual_gift_card),
        })
        setNotes(existingClose.notes ?? '')
        setSubmitted(true)
      }
      setLoading(false)
    }
    load()
  }, [])

  const expected = useMemo(() => ({
    cash:      todaySlips.reduce((s, sl) => s + (sl.payment_cash      || 0), 0),
    credit:    todaySlips.reduce((s, sl) => s + (sl.payment_credit    || 0), 0),
    debit:     todaySlips.reduce((s, sl) => s + (sl.payment_debit     || 0), 0),
    gift_card: todaySlips.reduce((s, sl) => s + (sl.payment_gift_card || 0), 0),
  }), [todaySlips])

  const totalRevenue = todaySlips.reduce((s, sl) => s + (sl.total || 0), 0)
  const totalTips    = todaySlips.reduce((s, sl) =>
    s + (sl.tips || []).reduce((t, tip) => t + (tip.cash_tip || 0) + (tip.card_tip || 0), 0), 0)

  const totalExpected = METHODS.reduce((s, m) => s + expected[m.key], 0)
  const totalActual   = METHODS.reduce((s, m) => s + (parseFloat(actual[m.key]) || 0), 0)
  const totalVariance = parseFloat((totalActual - totalExpected).toFixed(2))

  function variance(method) {
    const act = parseFloat(actual[method]) || 0
    return parseFloat((act - expected[method]).toFixed(2))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const data = {
      date:               TODAY,
      expected_cash:      expected.cash,
      expected_credit:    expected.credit,
      expected_debit:     expected.debit,
      expected_gift_card: expected.gift_card,
      actual_cash:        parseFloat(actual.cash)      || 0,
      actual_credit:      parseFloat(actual.credit)    || 0,
      actual_debit:       parseFloat(actual.debit)     || 0,
      actual_gift_card:   parseFloat(actual.gift_card) || 0,
      variance_cash:      variance('cash'),
      variance_credit:    variance('credit'),
      variance_debit:     variance('debit'),
      variance_gift_card: variance('gift_card'),
      closed_by:  user.id,
      closed_at:  new Date().toISOString(),
      notes:      notes || null,
    }
    await db.upsertClose(data)
    setSubmitted(true)
  }

  function handleExport() {
    const ws_data = [
      [`Daily Close — ${TODAY}`],
      [],
      [`Slips: ${todaySlips.length}`, `Revenue: ${fmt(totalRevenue)}`, `Tips: ${fmt(totalTips)}`],
      [],
      ['Method', 'Expected', 'Actual', 'Variance'],
      ...METHODS.map(({ key, label }) => [
        label, expected[key], parseFloat(actual[key]) || 0, variance(key),
      ]),
      [],
      ['TOTAL', totalExpected, totalActual, totalVariance],
      [],
      ['BALANCE (Total Variance)', '', '', totalVariance],
      [],
      ['Notes', notes || ''],
    ]

    const ws = XLSX.utils.aoa_to_sheet(ws_data)
    ws['!cols'] = [{ wch: 24 }, { wch: 13 }, { wch: 13 }, { wch: 13 }]

    const bold   = { font: { bold: true } }
    const boldLg = { font: { bold: true, sz: 13 } }
    ;['A','B','C','D'].forEach(c => { if (ws[`${c}5`])  ws[`${c}5`].s  = bold   })
    ;['A','B','C','D'].forEach(c => { if (ws[`${c}11`]) ws[`${c}11`].s = bold   })
    ;['A','B','C','D'].forEach(c => { if (ws[`${c}13`]) ws[`${c}13`].s = boldLg })

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Close')
    XLSX.writeFile(wb, `daily_close_${TODAY}.xlsx`)
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Daily Close</h1>
          <p className="text-sm text-gray-500">{TODAY}</p>
        </div>
        <button
          onClick={handleExport}
          className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
        >
          <Download size={16} /> Export to Excel
        </button>
      </div>

      {submitted && (
        <div className="bg-green-50 border border-green-200 text-green-700 rounded-lg px-4 py-3 text-sm mb-5">
          Daily close submitted. You can update it below if needed.
        </div>
      )}

      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Slips</p>
          <p className="text-2xl font-bold">{todaySlips.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Revenue</p>
          <p className="text-2xl font-bold text-pink-700">{fmt(totalRevenue)}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Tips</p>
          <p className="text-2xl font-bold text-gray-700">{fmt(totalTips)}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mb-5">
          <div className="grid grid-cols-4 text-xs font-semibold text-gray-500 uppercase px-5 py-3 border-b border-gray-100 bg-gray-50">
            <span>Method</span>
            <span className="text-right">Expected</span>
            <span className="text-right">Actual</span>
            <span className="text-right">Variance</span>
          </div>
          {METHODS.map(({ key, label }) => {
            const v = variance(key)
            return (
              <div key={key} className="grid grid-cols-4 items-center px-5 py-3 border-b border-gray-100 last:border-0">
                <span className="text-sm font-medium text-gray-700">{label}</span>
                <span className="text-sm text-right text-gray-600">{fmt(expected[key])}</span>
                <div className="flex justify-end">
                  <input
                    type="number" step="0.01" min="0" placeholder="0.00"
                    value={actual[key]}
                    onChange={e => setActual(a => ({ ...a, [key]: e.target.value }))}
                    className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm text-right focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                </div>
                <span className={`text-sm text-right font-medium ${v === 0 ? 'text-gray-400' : v > 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {v > 0 ? '+' : ''}{fmt(v)}
                </span>
              </div>
            )
          })}
          <div className="grid grid-cols-4 items-center px-5 py-3 bg-gray-50 font-semibold text-sm border-t border-gray-200">
            <span>Total</span>
            <span className="text-right">{fmt(totalExpected)}</span>
            <span className="text-right">{fmt(totalActual)}</span>
            <span className={`text-right ${totalVariance === 0 ? 'text-gray-400' : 'text-red-600'}`}>
              {totalVariance > 0 ? '+' : ''}{fmt(totalVariance)}
            </span>
          </div>
        </div>

        <StaffBreakdown slips={todaySlips} />

        <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5">
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea
            rows={2} value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Any notes for today's close…"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 resize-none"
          />
        </div>

        <button
          type="submit"
          className="w-full flex items-center justify-center gap-2 bg-pink-600 text-white rounded-lg py-3 text-sm font-medium hover:bg-pink-700"
        >
          <Lock size={16} />
          {submitted ? 'Update Daily Close' : 'Submit Daily Close'}
        </button>
      </form>
    </div>
  )
}
