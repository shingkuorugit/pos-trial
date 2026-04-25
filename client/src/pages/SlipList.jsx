import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { fmt } from '../utils/calculations.js'
import { Plus, Eye, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react'

function localToday() {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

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
  const TODAY = localToday()

  const [selectedDate, setSelectedDate] = useState(TODAY)
  const [allSlips,     setAllSlips]     = useState([])
  const [loading,      setLoading]      = useState(true)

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
  const totalRevenue   = activeSlips.reduce((sum, s) => sum + (s.total || 0), 0)

  function stepDate(delta) {
    const next = addDays(selectedDate, delta)
    if (next <= TODAY) setSelectedDate(next)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Individual Slips</h1>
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

        <Link
          to="/slips/new"
          className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 transition-colors"
        >
          <Plus size={16} /> New Slip
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Slips</p>
          <p className="text-2xl font-bold text-gray-900">{loading ? '—' : activeSlips.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <p className="text-xs text-gray-500 mb-1">Revenue</p>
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
            const techNames = [...new Set(slip.line_items?.map(li => li.techName).filter(Boolean))]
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
                  <p className="text-xs text-gray-500 truncate">{techNames.join(' · ') || '—'}</p>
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
