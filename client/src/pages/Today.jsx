import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, CalendarDays, BookOpen, Bell, CheckCircle2, Clock, Users, DollarSign, UserPlus, AlertTriangle } from 'lucide-react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday } from '../utils/calculations.js'
import { addDays, salonToUtc, utcToSalon, formatMinutes, formatDateLabel, techsWithoutHours } from '../utils/schedule.mjs'
import { atLeast } from '../utils/roles.js'
import { fill } from '../utils/adminTranslations.js'
import SetupChecklist from '../components/SetupChecklist.jsx'
import CheckInCard from '../components/CheckInCard.jsx'
import UnclosedDays from '../components/UnclosedDays.jsx'
import { useCloseStatus } from '../hooks/useCloseStatus.js'
import { addDaysStr } from '../utils/closeStatus.mjs'

// Front desk home screen: what's happening today at a glance, plus the
// buttons used most. Read-only — every tile links to the page that does the work.

const LIVE = ['pending', 'booked', 'arrived', 'started']

export default function Today() {
  const { role } = useAuth()
  const { t } = useLanguage()
  const today = torontoToday()
  const canSeeSales = atLeast(role, 'manager')
  const isOwner = role === 'owner'
  const [state, setState] = useState({ loading: true })
  const closeIssues = useCloseStatus(true)
  const [newClientIds, setNewClientIds] = useState(() => new Set()) // clients on their first visit (migration 055)

  useEffect(() => {
    let alive = true
    const load = () => Promise.all([
      db.getCalendarData(salonToUtc(today, 0).toISOString(), salonToUtc(addDays(today, 1), 0).toISOString()).catch(() => ({ appointments: [] })),
      db.getTechs().catch(() => []),
      db.countBookingAlerts().catch(() => 0),
      db.getClose(today).catch(() => null),
      canSeeSales ? db.getSlipsByDate(today).catch(() => []) : Promise.resolve([]),
      db.getShiftData(today, today).then(d => d.patterns).catch(() => null), // null = couldn't load: don't warn
      db.getHoursProblems().catch(() => []),
    ]).then(([cal, techs, alerts, close, slips, patterns, hoursProblems]) => {
      if (alive) setState({ loading: false, appts: cal.appointments ?? [], techs, alerts, close, slips, patterns, hoursProblems, nowMs: Date.now() })
      db.getNewClientIds((cal.appointments ?? []).map(a => a.client_id)).then(ids => { if (alive) setNewClientIds(ids) })
    })
    load()
    const id = setInterval(load, 60000)
    window.addEventListener('focus', load)
    return () => { alive = false; clearInterval(id); window.removeEventListener('focus', load) }
  }, [today, canSeeSales])

  if (state.loading) return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>

  const { appts, techs, alerts, close, slips, patterns, hoursProblems, nowMs } = state
  const noHours = patterns ? techsWithoutHours(techs, patterns, today) : []
  const techName = id => techs.find(x => x.id === id)?.name ?? ''
  const startOf = a => (a.items?.[0]?.start_at ? new Date(a.items[0].start_at) : null)
  const sorted = [...appts].sort((a, b) => (startOf(a)?.getTime() ?? 0) - (startOf(b)?.getTime() ?? 0))
  const upcoming = sorted.filter(a => ['pending', 'booked'].includes(a.status) && (startOf(a)?.getTime() ?? 0) >= nowMs - 15 * 60000)
  const inChair = sorted.filter(a => ['arrived', 'started'].includes(a.status))
  const doneCount = sorted.filter(a => a.status === 'completed').length
  const waitingCheckout = sorted.filter(a => LIVE.includes(a.status) && (startOf(a)?.getTime() ?? Infinity) < nowMs - 15 * 60000 && !['arrived', 'started'].includes(a.status))

  const liveSlips = slips.filter(s => !s.is_voided)
  const sales = liveSlips.reduce((sum, s) => sum + (Number(s.total) || 0), 0)
  const tips = liveSlips.reduce((sum, s) => sum + (s.tips ?? []).reduce((x, tp) => x + (Number(tp.cash_tip) || 0) + (Number(tp.card_tip) || 0), 0), 0)

  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-gray-900">{t.td_title}</h1>
        <p className="text-sm text-gray-500">{formatDateLabel(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div>

      <UnclosedDays days={closeIssues.red} t={t} ownerOnlyBefore={isOwner ? null : addDaysStr(today, -1)} />
      <UnclosedDays variance days={closeIssues.large} t={t} />

      {/* Quick actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <QuickAction to="/slips/new" icon={Plus} label={t.td_newSlip} primary />
        <QuickAction to="/calendar" icon={CalendarDays} label={t.td_calendar} />
        <QuickAction to="/clients" icon={UserPlus} label={t.td_clients} hide={!isOwner} />
        <QuickAction to="/daily-close" icon={BookOpen} label={t.td_close} />
      </div>

      {hoursProblems.length > 0 && (
        <Link to={`/calendar?date=${hoursProblems[0].issues[0].date}&appt=${hoursProblems[0].appt.id}`}
          className="flex items-start gap-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 mb-6 hover:bg-red-100">
          <AlertTriangle size={20} className="text-red-600 shrink-0 mt-0.5" />
          <span className="text-sm text-red-900">
            <span className="block font-semibold">{fill(t.td_noStaff, { n: hoursProblems.length })}</span>
            <span className="block mt-0.5">{hoursProblems.slice(0, 3).map(p => `${p.appt.customer_name || '—'} · ${formatDateLabel(p.issues[0].date)} ${formatMinutes(p.issues[0].start)} (${techName(p.issues[0].techId) || '—'})`).join(' · ')}{hoursProblems.length > 3 ? ` · +${hoursProblems.length - 3}` : ''}</span>
            <span className="block mt-0.5 text-red-700">{t.td_noStaffD}</span>
          </span>
        </Link>
      )}

      {noHours.length > 0 && (
        <Link to="/staff-hours" className="flex items-start gap-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 mb-6 hover:bg-red-100">
          <AlertTriangle size={20} className="text-red-600 shrink-0 mt-0.5" />
          <span className="text-sm text-red-900">
            <span className="block font-semibold">{fill(t.td_noHours, { names: noHours.map(x => x.name).join(', ') })}</span>
            <span className="block mt-0.5">{t.td_noHoursD}</span>
          </span>
        </Link>
      )}

      {isOwner && <SetupChecklist variant="nudge" />}

      {/* Staff recommendation → wait time: front desk checks techs in as they arrive */}
      <CheckInCard today={today} />

      {/* Needs attention */}
      {(alerts > 0 || waitingCheckout.length > 0) && (
        <div className="flex flex-col gap-2 mb-6">
          {alerts > 0 && (
            <Link to="/calendar" className="flex items-center gap-3 rounded-xl border border-pink-200 bg-pink-50 px-4 py-3 hover:bg-pink-100">
              <Bell size={18} className="text-pink-600" />
              <span className="text-sm font-medium text-pink-900">{fill(t.td_alerts, { n: alerts })}</span>
            </Link>
          )}
          {waitingCheckout.length > 0 && (
            <Link to="/calendar" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 hover:bg-amber-100">
              <Clock size={18} className="text-amber-600" />
              <span className="text-sm font-medium text-amber-900">{fill(t.td_late, { n: waitingCheckout.length })}</span>
            </Link>
          )}
        </div>
      )}

      {/* Numbers */}
      <div className={`grid gap-3 mb-6 ${canSeeSales ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        <Stat icon={CalendarDays} label={t.td_comingUp} value={upcoming.length} to="/calendar" />
        <Stat icon={Users} label={t.td_inChair} value={inChair.length} to="/calendar" />
        <Stat icon={CheckCircle2} label={t.td_done} value={doneCount} to="/slips" />
        {canSeeSales && <Stat icon={DollarSign} label={t.td_sales} value={fmt(sales)} sub={fill(t.td_salesSub, { n: liveSlips.length, tips: fmt(tips) })} to="/slips" />}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {/* Next appointments */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
            <h2 className="font-semibold text-gray-800">{t.td_next}</h2>
            <Link to="/calendar" className="text-xs text-pink-600 hover:underline">{t.td_openCalendar}</Link>
          </div>
          {upcoming.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-400 text-center">{t.td_noneLeft}</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {upcoming.slice(0, 6).map(a => {
                const start = startOf(a)
                return (
                  <li key={a.id}>
                    <Link to={`/calendar?appt=${a.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-gray-50">
                      <span className="text-sm font-semibold text-gray-900 w-16 shrink-0">{start ? formatMinutes(utcToSalon(start).minutes) : ''}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-gray-900 truncate">{a.customer_name || t.td_walkIn}{a.client_id && newClientIds.has(a.client_id) && <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-pink-600 text-white align-middle">{t.cal_newClient}</span>}</span>
                        <span className="block text-xs text-gray-500 truncate">{[...new Set((a.items ?? []).map(i => techName(i.tech_id)).filter(Boolean))].join(', ')}</span>
                      </span>
                      {a.status === 'pending' && <span className="text-[10px] font-semibold uppercase text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">{t.td_pending}</span>}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* End of day */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col gap-3">
          <h2 className="font-semibold text-gray-800">{t.td_endOfDay}</h2>
          {close ? (
            <p className="text-sm text-green-700 flex items-center gap-2"><CheckCircle2 size={16} /> {t.td_closed}</p>
          ) : (
            <p className="text-sm text-gray-600">{t.td_notClosed}</p>
          )}
          <Link to="/daily-close" className="self-start inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <BookOpen size={14} /> {close ? t.td_viewClose : t.td_close}
          </Link>
        </div>
      </div>
    </div>
  )
}

function QuickAction({ to, icon: Icon, label, primary, hide }) {
  if (hide) return null
  return (
    <Link to={to} className={`flex flex-col items-center justify-center gap-1.5 rounded-xl px-3 py-4 text-sm font-semibold transition-colors ${
      primary ? 'bg-pink-600 text-white hover:bg-pink-700' : 'bg-white border border-gray-200 text-gray-800 hover:border-pink-300 hover:bg-pink-50'
    }`}>
      <Icon size={22} />
      {label}
    </Link>
  )
}

function Stat({ icon: Icon, label, value, sub, to }) {
  return (
    <Link to={to} className="bg-white rounded-xl border border-gray-200 px-4 py-3 hover:border-pink-300">
      <p className="text-xs text-gray-500 flex items-center gap-1.5"><Icon size={13} /> {label}</p>
      <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
      {sub && <p className="text-[11px] text-gray-400">{sub}</p>}
    </Link>
  )
}
