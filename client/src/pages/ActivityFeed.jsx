import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { db } from '../lib/db.js'
import { supabase } from '../lib/supabase.js'
import { Activity, Mail, RefreshCw, ChevronDown } from 'lucide-react'

const ROLE_LABELS = { owner: 'Owner', manager: 'Manager', tech: 'Tech', unknown: '—' }
const ROLE_COLORS = {
  owner:   'bg-purple-100 text-purple-700',
  manager: 'bg-blue-100 text-blue-700',
  tech:    'bg-green-100 text-green-700',
  unknown: 'bg-gray-100 text-gray-500',
}

function formatTs(ts) {
  const d = new Date(ts)
  return d.toLocaleString('en-CA', {
    timeZone: 'America/Toronto',
    month:    'short',
    day:      'numeric',
    year:     'numeric',
    hour:     'numeric',
    minute:   '2-digit',
    hour12:   true,
  })
}

export default function ActivityFeed() {
  const { user, role } = useAuth()
  const isOwner = role === 'owner'

  const [logs,       setLogs]       = useState([])
  const [loading,    setLoading]    = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [days,       setDays]       = useState(7)
  const [filterRole, setFilterRole] = useState('all')
  const [sending,    setSending]    = useState(false)
  const [emailMsg,   setEmailMsg]   = useState('')

  async function load(showRefresh = false) {
    if (showRefresh) setRefreshing(true)
    const all = await db.getActivityLog(500)
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - (days === 0 ? 3650 : days))
    setLogs(all.filter(l => new Date(l.logged_at) >= cutoff))
    setLoading(false)
    setRefreshing(false)
  }

  useEffect(() => { load() }, [days])

  const filtered = filterRole === 'all' ? logs : logs.filter(l => l.role === filterRole)

  async function handleEmailReport() {
    setSending(true)
    setEmailMsg('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      const res = await fetch('/api/activity-email', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify({ days }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Email failed')
      setEmailMsg(`Sent to ${json.sentTo?.join(', ')}`)
    } catch (err) {
      setEmailMsg(`Error: ${err.message}`)
    } finally {
      setSending(false)
    }
  }

  if (loading) {
    return <div className="text-center py-16 text-gray-400">Loading activity…</div>
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity size={20} className="text-pink-600" />
          <h1 className="text-xl font-bold text-gray-900">Activity Feed</h1>
          <span className="text-sm text-gray-400">{filtered.length} entries</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date range */}
          <div className="relative">
            <select
              value={days}
              onChange={e => setDays(Number(e.target.value))}
              className="appearance-none border border-gray-300 rounded-lg px-3 py-1.5 pr-7 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
            >
              <option value={1}>Today</option>
              <option value={3}>Last 3 days</option>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={0}>All time</option>
            </select>
            <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>

          {/* Role filter */}
          <div className="relative">
            <select
              value={filterRole}
              onChange={e => setFilterRole(e.target.value)}
              className="appearance-none border border-gray-300 rounded-lg px-3 py-1.5 pr-7 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
            >
              <option value="all">All roles</option>
              <option value="owner">Owner</option>
              <option value="manager">Manager</option>
              <option value="tech">Tech</option>
            </select>
            <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>

          <button
            onClick={() => load(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 border border-gray-300 rounded-lg px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>

          {isOwner && (
            <button
              onClick={handleEmailReport}
              disabled={sending}
              className="flex items-center gap-1.5 bg-pink-600 text-white rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-50"
            >
              <Mail size={14} />
              {sending ? 'Sending…' : 'Email Report'}
            </button>
          )}
        </div>
      </div>

      {emailMsg && (
        <div className={`rounded-lg px-4 py-2 text-sm ${emailMsg.startsWith('Error') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          {emailMsg}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="text-center py-16 text-gray-400">No activity in this period.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 font-medium text-gray-600">Date / Time</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">User</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Role</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Event</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map(log => (
                <tr key={log.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                    {formatTs(log.logged_at)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{log.user_name ?? '—'}</div>
                    <div className="text-xs text-gray-400">{log.user_email ?? ''}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_COLORS[log.role] ?? ROLE_COLORS.unknown}`}>
                      {ROLE_LABELS[log.role] ?? log.role ?? '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600 capitalize">{log.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
