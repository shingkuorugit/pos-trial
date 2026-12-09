import { useState, useEffect } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { useAuth } from '../context/AuthContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { BarChart2 } from 'lucide-react'
import ExportButton from '../components/ExportButton.jsx'
import BookingReport from './reports/BookingReport.jsx'
import EarlyFinishReport from './reports/EarlyFinishReport.jsx'
import { ReportTabs } from '../components/SectionTabs.jsx'
import { useSearchParams, useNavigate } from 'react-router-dom'

const TODAY = torontoToday()

function SalesReport() {
  const { t } = useLanguage()
  const [dateFrom, setDateFrom] = useState(TODAY)
  const [dateTo,   setDateTo]   = useState(TODAY)
  const [report,   setReport]   = useState(null)
  const [loading,  setLoading]  = useState(false)

  async function runReport() {
    setLoading(true)
    const slips = (await db.getSlipsByRange(dateFrom, dateTo)).filter(s => !s.is_voided)

    const totalRevenue  = slips.reduce((s, sl) => s + (sl.subtotal || 0), 0)
    const totalTax      = slips.reduce((s, sl) => s + (sl.tax_amount || 0), 0)
    const totalDiscount = slips.reduce((s, sl) => s + (sl.discount_amount || 0), 0)
    const totalTips     = slips.reduce((s, sl) =>
      s + (sl.tips || []).reduce((t, tip) => t + (tip.cash_tip || 0) + (tip.card_tip || 0), 0), 0)

    const byTech = {}
    slips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!byTech[li.techName]) byTech[li.techName] = { revenue: 0, services: 0 }
        byTech[li.techName].revenue  += li.price || 0
        byTech[li.techName].services += 1
      })
    })

    const byService = {}
    slips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!byService[li.serviceName]) byService[li.serviceName] = { count: 0, revenue: 0, category: li.serviceCategory }
        byService[li.serviceName].count   += 1
        byService[li.serviceName].revenue += li.price || 0
      })
    })

    const byPayment = { cash: 0, credit: 0, debit: 0, gift_card: 0 }
    slips.forEach(sl => {
      byPayment.cash      += sl.payment_cash      || 0
      byPayment.credit    += sl.payment_credit    || 0
      byPayment.debit     += sl.payment_debit     || 0
      byPayment.gift_card += sl.payment_gift_card || 0
    })

    setReport({ totalRevenue, totalTax, totalDiscount, totalTips, slipCount: slips.length, byTech, byService, byPayment })
    setLoading(false)
  }

  function handleExport() {
    if (!report) return
    const sections = [
      ['SUMMARY'],
      ['Slips', report.slipCount],
      ['Revenue', report.totalRevenue.toFixed(2)],
      ['Tax', report.totalTax.toFixed(2)],
      ['Tips', report.totalTips.toFixed(2)],
      ['Discounts', report.totalDiscount.toFixed(2)],
      [],
      ['BY TECH', 'Services', 'Revenue'],
      ...Object.entries(report.byTech).map(([name, d]) => [name, d.services, d.revenue.toFixed(2)]),
      [],
      ['TOP SERVICES', 'Count', 'Revenue'],
      ...Object.entries(report.byService).sort((a, b) => b[1].count - a[1].count).map(([name, d]) => [name, d.count, d.revenue.toFixed(2)]),
    ]
    const csv = sections.map(r => r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `report_${dateFrom}_to_${dateTo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.reports_from}</label>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.reports_to}</label>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </div>
          <button
            onClick={runReport}
            disabled={loading}
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 disabled:opacity-60"
          >
            <BarChart2 size={16} /> {loading ? t.loading : t.reports_run}
          </button>
          {report && <ExportButton onExport={handleExport} label={t.reports_exportCsv} />}
        </div>
      </div>

      {report && (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              [t.reports_slips,   report.slipCount],
              [t.reports_revenue, fmt(report.totalRevenue)],
              [t.reports_tax,     fmt(report.totalTax)],
              [t.reports_tips,    fmt(report.totalTips)],
            ].map(([label, value]) => (
              <div key={label} className="bg-white rounded-xl border border-gray-200 p-4">
                <p className="text-xs text-gray-500 mb-1">{label}</p>
                <p className="text-xl font-bold text-gray-900">{value}</p>
              </div>
            ))}
          </div>

          {report.slipCount === 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-400">
              {t.reports_noSlips}
            </div>
          )}

          {Object.keys(report.byTech).length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
                <h2 className="font-semibold text-gray-800">{t.reports_byTech}</h2>
              </div>
              <div className="divide-y divide-gray-100">
                {Object.entries(report.byTech)
                  .sort((a, b) => b[1].revenue - a[1].revenue)
                  .map(([name, data]) => (
                    <div key={name} className="flex items-center justify-between px-5 py-3 text-sm">
                      <span className="font-medium text-gray-800">{name}</span>
                      <div className="flex gap-6 text-gray-500">
                        <span>{data.services} {t.reports_servicesCount}</span>
                        <span>{fmt(data.revenue)} {t.reports_revenueLabel}</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {Object.keys(report.byService).length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
                <h2 className="font-semibold text-gray-800">{t.reports_topServices}</h2>
              </div>
              <div className="divide-y divide-gray-100">
                {Object.entries(report.byService)
                  .sort((a, b) => b[1].count - a[1].count)
                  .slice(0, 15)
                  .map(([name, data]) => (
                    <div key={name} className="flex items-center justify-between px-5 py-3 text-sm">
                      <div>
                        <span className="font-medium text-gray-800">{name}</span>
                        <span className="text-xs text-gray-400 ml-2">{data.category}</span>
                      </div>
                      <div className="flex gap-6 text-gray-500">
                        <span>{data.count}×</span>
                        <span>{fmt(data.revenue)}</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {Object.values(report.byPayment).some(v => v > 0) && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
                <h2 className="font-semibold text-gray-800">{t.reports_paymentMethods}</h2>
              </div>
              <div className="divide-y divide-gray-100">
                {Object.entries(report.byPayment).map(([method, amount]) => (
                  <div key={method} className="flex justify-between px-5 py-3 text-sm">
                    <span className="text-gray-600 capitalize">{method.replace('_', ' ')}</span>
                    <span className="font-medium">{fmt(amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function Reports() {
  const { t } = useLanguage()
  const { role } = useAuth()
  const isOwner = role === 'owner' // Early finishes is owner-only
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const fromUrl = params.get('tab')
  // No ?tab= -> reopen the last one used, and put it in the URL so the tab strip highlights it.
  useEffect(() => {
    if (fromUrl === 'sales' || fromUrl === 'bookings' || (fromUrl === 'early' && isOwner)) {
      try { localStorage.setItem('reports_tab', fromUrl) } catch { /* ignore */ }
      return
    }
    let last = 'sales'
    try { const saved = localStorage.getItem('reports_tab'); last = saved === 'bookings' || (saved === 'early' && isOwner) ? saved : 'sales' } catch { /* ignore */ }
    navigate(`/reports?tab=${last}`, { replace: true })
  }, [fromUrl, navigate, isOwner])
  const tab = fromUrl === 'bookings' || (fromUrl === 'early' && isOwner) ? fromUrl : 'sales'
  return (
    <div>
      <ReportTabs />
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{t.reports_title}</h1>
      {tab === 'bookings' ? <BookingReport /> : tab === 'early' ? <EarlyFinishReport /> : <SalesReport />}
    </div>
  )
}
