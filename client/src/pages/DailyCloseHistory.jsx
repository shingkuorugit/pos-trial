import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { fmt } from '../utils/calculations.js'
import { BookOpen, ChevronRight, Activity } from 'lucide-react'

export default function DailyCloseHistory() {
  const { role } = useAuth()
  const isOwner  = role === 'owner'

  const [closes,  setCloses]  = useState([])
  const [editLog, setEditLog] = useState([])
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()

  useEffect(() => {
    const fetches = [db.getAllCloses()]
    if (isOwner) fetches.push(db.getEditLog())
    Promise.all(fetches).then(([closes, log]) => {
      setCloses(closes)
      if (log) setEditLog(log)
      setLoading(false)
    })
  }, [isOwner])

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>

  const totalVariance = closes.reduce((s, c) => {
    const v = (c.variance_cash || 0) + (c.variance_credit || 0) + (c.variance_debit || 0) +
              (c.variance_etransfer || 0) + (c.variance_gift_card || 0)
    return s + v
  }, 0)

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Close History</h1>
          <p className="text-sm text-gray-500 mt-0.5">{closes.length} closes on record</p>
        </div>
      </div>

      {closes.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <BookOpen className="mx-auto mb-3 text-gray-300" size={40} />
          <p className="text-gray-500">No daily closes submitted yet</p>
        </div>
      ) : (
        <>
          {/* Summary strip */}
          <div className="grid grid-cols-3 gap-3 mb-6">
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-xs text-gray-500 mb-1">Total Closes</p>
              <p className="text-2xl font-bold text-gray-900">{closes.length}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-xs text-gray-500 mb-1">Total Collected</p>
              <p className="text-2xl font-bold text-pink-700">
                {fmt(closes.reduce((s, c) => s + (c.actual_cash || 0) + (c.actual_credit || 0) + (c.actual_debit || 0) + (c.actual_etransfer || 0) + (c.actual_gift_card || 0), 0))}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-xs text-gray-500 mb-1">Cumulative Variance</p>
              <p className={`text-2xl font-bold ${Math.abs(totalVariance) < 0.01 ? 'text-gray-400' : totalVariance > 0 ? 'text-green-600' : 'text-red-600'}`}>
                {totalVariance > 0 ? '+' : ''}{fmt(totalVariance)}
              </p>
            </div>
          </div>

          {/* Close list */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="grid grid-cols-5 text-xs font-semibold text-gray-500 uppercase px-5 py-3 border-b border-gray-100 bg-gray-50">
              <span>Date</span>
              <span className="text-right">Expected</span>
              <span className="text-right">Actual</span>
              <span className="text-right">Variance</span>
              <span className="text-right">Notes</span>
            </div>
            {closes.map(c => {
              const actual   = (c.actual_cash   || 0) + (c.actual_credit   || 0) + (c.actual_debit   || 0) + (c.actual_etransfer   || 0) + (c.actual_gift_card   || 0)
              const variance = parseFloat(((c.variance_cash || 0) + (c.variance_credit || 0) + (c.variance_debit || 0) + (c.variance_etransfer || 0) + (c.variance_gift_card || 0)).toFixed(2))
              const expected = parseFloat((actual - variance).toFixed(2))
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate(`/daily-close?date=${c.date}`)}
                  className="w-full grid grid-cols-5 items-center px-5 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 text-left"
                >
                  <span className="text-sm font-medium text-gray-800">{c.date}</span>
                  <span className="text-sm text-right text-gray-600">{fmt(expected)}</span>
                  <span className="text-sm text-right text-gray-700 font-medium">{fmt(actual)}</span>
                  <span className={`text-sm text-right font-semibold ${variance === 0 ? 'text-gray-400' : variance > 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {variance > 0 ? '+' : ''}{fmt(variance)}
                  </span>
                  <span className="text-xs text-right text-gray-400 truncate pl-2 flex items-center justify-end gap-1">
                    <span className="truncate">{c.notes || '—'}</span>
                    <ChevronRight size={13} className="shrink-0 text-gray-300" />
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )}

      {isOwner && (
        <div className="mt-8">
          <div className="flex items-center gap-2 mb-4">
            <Activity size={18} className="text-pink-500" />
            <h2 className="text-lg font-bold text-gray-900">Edit Activity</h2>
            <span className="text-xs text-gray-400 ml-1">(last 100 edits)</span>
          </div>

          {editLog.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
              <p className="text-sm text-gray-400">No transaction edits recorded yet.</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              {editLog.map(entry => {
                const when = new Date(entry.changed_at)
                const dateStr = when.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })
                const timeStr = when.toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => navigate(`/slips/${entry.slip_id}`)}
                    className="w-full flex items-start gap-3 px-5 py-3.5 border-b border-gray-100 last:border-0 hover:bg-gray-50 text-left"
                  >
                    <div className="mt-0.5 w-2 h-2 rounded-full bg-pink-400 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-gray-800">
                        Changes have been made to a transaction on{' '}
                        <span className="font-medium">{entry.slip_date}</span>
                        {entry.client_name ? (
                          <> (<span className="font-medium">{entry.client_name}</span>)</>
                        ) : null}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {entry.changed_by_name} · {dateStr} at {timeStr}
                      </p>
                    </div>
                    <ChevronRight size={14} className="shrink-0 text-gray-300 mt-1" />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
