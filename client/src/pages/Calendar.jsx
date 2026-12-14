import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Type, ChevronLeft, ChevronRight, Plus, Bell, BellRing, CalendarPlus, Ban, Users, AlertCircle, AlertTriangle, Footprints, Utensils, FileUp } from 'lucide-react'
import { db, hasOpenChangeRequest } from '../lib/db.js'
import { parseEmailPrefs, STAFF_ACTION_EMAIL } from '../utils/emailPrefs.mjs'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useWalkinOn } from '../hooks/useWalkin.js'
import { torontoToday, fmt } from '../utils/calculations.js'
import {
  addDays, mondayOf, weekDates, formatDateLabel, shiftsForDate, toMinutes, formatShifts,
  salonToUtc, utcToSalon, salonNowMinutes, techColor, formatMinutes, techsWithoutHours,
} from '../utils/schedule.mjs'
import { STATUS_STYLE, guestLabel, totalLabel, notifyBookingAlertsChanged, assignApptColors, CLEANUP_HATCH, needsPrice, isLunchBlock } from '../utils/calendar.js'
import CalendarGrid from '../components/calendar/CalendarGrid.jsx'
import { TEXT_SIZES, ROW_SIZES, TEXT_KEY, ROW_KEY, cleanText, cleanRow } from '../utils/calendarView.mjs'
import AppointmentForm from '../components/calendar/AppointmentForm.jsx'
import Checkout from './Checkout.jsx'
import BigWindow from '../components/BigWindow.jsx'
import AppointmentDetails from '../components/calendar/AppointmentDetails.jsx'
import { BlockTimeModal, ConfirmDialog } from '../components/calendar/Dialogs.jsx'
import WalkInModal from '../components/calendar/WalkInModal.jsx'
import SplitServiceDialog from '../components/calendar/SplitServiceDialog.jsx'
import WaitlistModal from '../components/calendar/WaitlistModal.jsx'
import AppointmentImportModal from '../components/calendar/AppointmentImportModal.jsx'
import { isFrontDesk } from '../utils/roles.js'
import { toast } from '../components/Toast.jsx'
import { quickPricesOf } from '../utils/fairDay.js'

const POLL_MS = 60000
// Still-live statuses — flag an appointment stuck on an inactive tech if it's one
// of these; a completed/cancelled/no-show one is just history, nothing to fix.
const LIVE_STATUSES = ['pending', 'booked', 'arrived', 'started']

function readPref(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}
function writePref(key, value) {
  try { localStorage.setItem(key, value) } catch { /* ignore */ }
}

// pick = { serviceIds, onPick({ date, startMin, techId }), onClose }: the big-button checkout opens the calendar to choose the tech and the
// time in one click. Only techs who can do every service are shown; nothing else on the page opens.
export default function Calendar({ pick = null }) {
  const { role, techId: myTechId } = useAuth()
  const { t } = useLanguage()
  const [bigBook, setBigBook] = useState(null) // { date, startMin, techId }: big-button booking overlay for a clicked slot
  const walkinOn = useWalkinOn() === true   // Checkout goes to the big-button checkout only while it is switched on
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const today = torontoToday()
  const isManager = isFrontDesk(role) // front desk: book/edit any tech, walk-ins

  const date = params.get('date') || today
  const view = params.get('view') === 'week' ? 'week' : 'day'
  const [weekTechId, setWeekTechId] = useState(() => readPref('cal_week_tech', ''))
  const [textSize, setTextSize] = useState(() => cleanText(readPref(TEXT_KEY, '')))
  const [rowSize, setRowSize] = useState(() => cleanRow(readPref(ROW_KEY, '')))
  const [displayOpen, setDisplayOpen] = useState(false)
  const [waitlistOpen, setWaitlistOpen] = useState(false)
  const [waitlistOn, setWaitlistOn] = useState(false)
  const [showAll, setShowAll] = useState(() => readPref('cal_show_all', '1') === '1')

  // Reference data
  const [techs, setTechs] = useState([])
  const [archivedTechs, setArchivedTechs] = useState([])
  const [services, setServices] = useState([])
  const [techServices, setTechServices] = useState([])
  const [maxGroupSize, setMaxGroupSize] = useState(4)
  const [cleanup, setCleanup] = useState(5)
  const [lunchMin, setLunchMin] = useState(30)
  const [clientEmailsOn, setClientEmailsOn] = useState(false)
  const [emailPrefs, setEmailPrefs] = useState(() => parseEmailPrefs(null))
  // Range data
  const [shiftData, setShiftData] = useState({ patterns: [], overrides: [], timeOff: [] })
  const [cal, setCal] = useState({ appointments: [], blocks: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  // UI
  // { mode: 'view'|'edit'|'new', apptId?, appt?, defaults? } — can start open from
  // "book next visit" (router state) or a link to one appointment (?appt=)
  const [splitOffer, setSplitOffer] = useState(null)   // check-in offer: { apptId, guestIndex }
  const [panel, setPanel] = useState(() => {
    if (location.state?.rebook) return { mode: 'new', defaults: location.state.rebook }
    const a = params.get('appt')
    return a ? { mode: 'view', apptId: a } : null
  })
  const [walkIn, setWalkIn] = useState(false)
  const [apptImport, setApptImport] = useState(false) // owner: appointment import
  const [blockModal, setBlockModal] = useState(null)
  const [slotMenu, setSlotMenu] = useState(null)  // { x, y, col, minutes }
  const [alerts, setAlerts] = useState([])
  const [newClientIds, setNewClientIds] = useState(() => new Set()) // clients on their first visit (migration 055)
  const [regPatterns, setRegPatterns] = useState(null) // regular-hours patterns (null = not loaded: don't warn)
  const [hoursProblems, setHoursProblems] = useState([]) // bookings with nobody on duty (utils/hoursProblems.mjs)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [confirmState, setConfirmState] = useState(null)

  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  // A tech with no "who can do it" rows yet may do everything (same rule as the checkout)
  const pickable = id => !pick || pick.serviceIds.every(sid => {
    const rows = techServices.filter(r => r.tech_id === id)
    return rows.length === 0 || rows.some(r => r.service_id === sid)
  })

  function setNav(patch) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || (k === 'date' && v === today) || (k === 'view' && v === 'day')) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  // One-shot inputs (rebook / ?appt=) are used once — clear them so refresh/back doesn't reopen
  useEffect(() => {
    if (!location.state?.rebook && !params.get('appt')) return
    const next = new URLSearchParams(params)
    next.delete('appt')
    const qs = next.toString()
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : '' }, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Load reference data once ──
  useEffect(() => {
    Promise.all([db.getTechs(), db.getServices(), db.getTechServices(), db.getSettings()])
      .then(([ts, svcs, tsv, settings]) => {
        setTechs(ts.filter(x => x.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)))
        setArchivedTechs(ts.filter(x => !x.is_active))
        setServices(svcs.filter(s => s.is_active))
        setTechServices(tsv)
        setMaxGroupSize(Number(settings.booking_max_group_size) || 4)
        setLunchMin(Number(settings.lunch_duration_min) > 0 ? Number(settings.lunch_duration_min) : 30)
        setCleanup(settings.booking_cleanup_min != null && !isNaN(Number(settings.booking_cleanup_min)) ? Number(settings.booking_cleanup_min) : 5)
        setClientEmailsOn(settings.client_emails_disabled === 'false')
        setWaitlistOn(settings.waitlist_enabled === 'true' || settings.waitlist_enabled === true)
        if (isFrontDesk(role)) db.recheckWaitlist()
        setEmailPrefs(parseEmailPrefs(settings.email_prefs))
      })
      .catch(err => setError(err.message))
  }, [])

  // ── Range for the current view ──
  const rangeDates = useMemo(() => (view === 'week' ? weekDates(mondayOf(date)) : [date]), [view, date])
  const fromDate = rangeDates[0]
  const toDate = rangeDates[rangeDates.length - 1]

  useEffect(() => {
    let cancelled = false
    const fromIso = salonToUtc(fromDate, 0).toISOString()
    const toIso = salonToUtc(addDays(toDate, 1), 0).toISOString()
    Promise.all([db.getShiftData(fromDate, toDate), db.getCalendarData(fromIso, toIso), db.getBookingAlerts(), db.getHoursProblems().catch(() => null), db.getShiftData(today, today).then(d => d.patterns).catch(() => null)])
      .then(([sd, cd, al, hp, pats]) => {
        if (cancelled) return
        if (pats) setRegPatterns(pats)
        db.getNewClientIds((cd.appointments ?? []).map(a => a.client_id)).then(ids => { if (!cancelled) setNewClientIds(ids) })
        setShiftData(sd); setCal(cd); setAlerts(al); if (hp) setHoursProblems(hp); setLoading(false); setError('')
      })
      .catch(err => { if (!cancelled) { setError(err.message); setLoading(false) } })
    return () => { cancelled = true }
  }, [fromDate, toDate, reloadKey, today])

  // Refresh every minute and when the tab regains focus (new online bookings)
  useEffect(() => {
    const id = setInterval(reload, POLL_MS)
    const onFocus = () => reload()
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(id); window.removeEventListener('focus', onFocus) }
  }, [reload])

  // ── Permissions ──
  const canEditAppt = useCallback(
    appt => isManager || (myTechId && appt.items.some(it => it.tech_id === myTechId)),
    [isManager, myTechId],
  )
  const canDragItem = useCallback(
    (appt, item) => !['completed', 'cancelled'].includes(appt.status) && (isManager || item.tech_id === myTechId),
    [isManager, myTechId],
  )

  // Active + inactive, for looking up / showing who's on an EXISTING appointment
  // (an inactive tech can still have one sitting on their calendar). Never used
  // as the options list for picking a tech for a NEW line — that stays `techs`.
  const allTechs = useMemo(() => [...techs, ...archivedTechs], [techs, archivedTechs])

  // ── Columns ──
  // weekTechId can point at an inactive tech (e.g. clicked over from their day-view
  // column) — look them up in allTechs so week view doesn't silently jump to someone else.
  const weekTechActive = techs.find(x => x.id === weekTechId)
  const weekTechInactive = !weekTechActive ? archivedTechs.find(x => x.id === weekTechId) : null
  const weekTech = weekTechActive ?? weekTechInactive ?? techs.find(x => x.id === myTechId) ?? techs[0]

  const dayEventsByTech = useMemo(() => {
    const set = new Set()
    cal.appointments.forEach(a => a.items.forEach(it => { if (utcToSalon(it.start_at).date === date) set.add(it.tech_id) }))
    cal.blocks.forEach(b => { if (utcToSalon(b.start_at).date === date) set.add(b.tech_id) })
    return set
  }, [cal, date])

  const columns = useMemo(() => {
    const toCol = (tech, d, key, title) => {
      const r = shiftsForDate(shiftData, tech.id, d)
      const shifts = r.shifts.map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
      const muted = r.source === 'closed' ? t.cal_closed : r.source === 'time_off' ? t.cal_timeOff : shifts.length === 0 ? t.cal_notWorking : null
      return {
        key, date: d, techId: tech.id, title, shifts, muted,
        subtitle: shifts.length ? formatShifts(r.shifts) : muted,
        color: view === 'day' ? techColor(tech) : null,
        initial: tech.name.slice(0, 1).toUpperCase(),
      }
    }
    if (view === 'week') {
      if (!weekTech) return []
      return rangeDates.map(d => {
        const col = toCol(weekTech, d, d, formatDateLabel(d, { weekday: 'short', day: 'numeric' }))
        return weekTech.is_active ? col : { ...col, shifts: [], muted: t.ar_archived, subtitle: t.ar_archived }
      })
    }
    let list = techs
    if (pick) list = list.filter(x => pickable(x.id))
    else if (!showAll) {
      list = techs.filter(x => shiftsForDate(shiftData, x.id, date).shifts.length > 0 || dayEventsByTech.has(x.id))
      if (list.length === 0) list = techs
    }
    const archived = archivedTechs.filter(x => dayEventsByTech.has(x.id))
      .map(x => ({ ...toCol(x, date, x.id, `${x.name} (${t.ar_archived})`), shifts: [], muted: t.ar_archived, subtitle: t.ar_archived }))
    return [...list.map(x => toCol(x, date, x.id, x.name)), ...archived]
  }, [view, techs, archivedTechs, weekTech, rangeDates, date, showAll, shiftData, dayEventsByTech, t]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Events ──
  const apptColors = useMemo(() => assignApptColors(cal.appointments), [cal])
  const activeTechIds = useMemo(() => new Set(techs.map(x => x.id)), [techs])
  // service item id -> why nobody is on duty for it (stays until the booking is moved or the hours fixed)
  const problemByItem = useMemo(() => new Map(hoursProblems.flatMap(p => p.issues.map(i => [i.itemId, i]))), [hoursProblems])
  // The bell: bookings with no staff on duty (red, until resolved) + the usual new / pending alerts
  const bellList = useMemo(() => {
    const ids = new Set(hoursProblems.map(p => p.appt.id))
    return [...hoursProblems.map(p => p.appt), ...alerts.filter(a => !ids.has(a.id))]
  }, [hoursProblems, alerts])

  const events = useMemo(() => {
    const out = []
    const colKeyFor = (techId, d) => {
      if (view === 'week') return techId === weekTech?.id && rangeDates.includes(d) ? d : null
      return d === date ? techId : null
    }
    for (const appt of cal.appointments) {
      for (const it of appt.items) {
        const s = utcToSalon(it.start_at)
        const e = utcToSalon(it.end_at)
        const colKey = colKeyFor(it.tech_id, s.date)
        if (!colKey) continue
        // Cleanup after this service — unless the same person carries straight on with the same tech
        const continues = appt.items.some(o => o !== it && o.tech_id === it.tech_id && o.guest_index === it.guest_index && Date.parse(o.start_at) === Date.parse(it.end_at))
        out.push({
          key: `i:${it.id}`, kind: 'appt', colKey, appt, item: it,
          start: s.minutes, end: e.date === s.date ? e.minutes : 1440,
          label: guestLabel(appt, it), sublabel: it.service_name,
          draggable: canDragItem(appt, it),
          color: apptColors.get(appt.id),
          cleanupAfter: continues || appt.status === 'no_show' ? 0 : cleanup,
          techInactive: !activeTechIds.has(it.tech_id) && LIVE_STATUSES.includes(appt.status),
          hoursProblem: problemByItem.has(it.id),
          newClient: !!appt.client_id && newClientIds.has(appt.client_id),
        })
      }
    }
    for (const b of cal.blocks) {
      const s = utcToSalon(b.start_at)
      const e = utcToSalon(b.end_at)
      const colKey = colKeyFor(b.tech_id, s.date)
      if (!colKey) continue
      out.push({
        key: `b:${b.id}`, kind: 'block', colKey, block: b,
        start: s.minutes, end: e.date === s.date ? e.minutes : 1440,
        label: isLunchBlock(b) ? t.cal_lunch : (b.reason || t.cal_blockTime), sublabel: null, lunch: isLunchBlock(b),
        draggable: isManager || b.tech_id === myTechId,
      })
    }
    return out
  }, [cal, view, weekTech, rangeDates, date, canDragItem, isManager, myTechId, t, apptColors, cleanup, activeTechIds, problemByItem, newClientIds])

  // Services on screen still waiting for a price (earliest first) — reception fills these in spare time
  const tbdEvents = useMemo(
    () => events.filter(ev => ev.kind === 'appt' && needsPrice(ev.appt, ev.item)).sort((a, b) => a.start - b.start),
    [events],
  )

  // Visible hours: 9am–8pm, stretched to fit shifts and bookings
  const { startMin, endMin } = useMemo(() => {
    let lo = 9 * 60, hi = 20 * 60
    columns.forEach(c => c.shifts.forEach(s => { lo = Math.min(lo, s.start); hi = Math.max(hi, s.end) }))
    events.forEach(ev => { lo = Math.min(lo, ev.start); hi = Math.max(hi, ev.end) })
    return { startMin: Math.max(0, Math.floor(lo / 60) * 60), endMin: Math.min(1440, Math.ceil(hi / 60) * 60) }
  }, [columns, events])

  const scrollToMin = useMemo(() => {
    const isToday = rangeDates.includes(today)
    return isToday ? Math.max(startMin, salonNowMinutes() - 60) : startMin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, view])

  // ── Overlap confirm (promise-based) ──
  const askConfirm = useCallback(opts => new Promise(resolve => setConfirmState({ ...opts, resolve })), [])

  /** Runs fn(false); on an overlap asks "Book anyway?" and runs fn(true). Resolves true if saved. */
  const withOverlapConfirm = useCallback(async fn => {
    try {
      await fn(false)
      return true
    } catch (err) {
      if (err.code !== 'OVERLAP') throw err
      const ok = await askConfirm({ title: t.cal_overlapTitle, message: t.cal_overlapMsg, confirmLabel: t.cal_bookAnyway })
      if (!ok) return false
      await fn(true)
      return true
    }
  }, [askConfirm, t])

  // ── Interactions ──
  function handleSlotClick(col, minutes, pos) {
    if (pick) {
      if (!pickable(col.techId)) return
      pick.onPick({ date: col.date, startMin: minutes, techId: col.techId })
      return
    }
    if (!isManager && col.techId !== myTechId) return
    if (!techs.some(x => x.id === col.techId)) return // archived tech: history only
    setSlotMenu({ ...pos, col, minutes })
  }

  async function openAppointment(apptId) {
    setPanel({ mode: 'view', apptId })
    const a = cal.appointments.find(x => x.id === apptId) ?? alerts.find(x => x.id === apptId)
    if (a && !a.seen_by_staff) {
      await db.markAppointmentSeen(apptId)
      setAlerts(list => list.map(x => (x.id === apptId ? { ...x, seen_by_staff: true } : x)).filter(x => x.status === 'pending' || !x.seen_by_staff || hasOpenChangeRequest(x)))
      notifyBookingAlertsChanged()
    }
  }

  function handleEventClick(ev) {
    if (pick) return
    if (ev.kind === 'block') {
      if (isManager || ev.block.tech_id === myTechId) setBlockModal({ block: ev.block })
      return
    }
    openAppointment(ev.appt.id)
  }

  // "Split service": the guest's services become separate blocks that move one at a time. Remembered on this device;
  // a guest whose services are already with different techs is treated the same way.
  const [splitSet, setSplitSet] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('cal_split_guests') || '[]')) } catch { return new Set() } })
  function markSplit(apptId, guestIndex) {
    setSplitSet(prev => {
      const next = new Set(prev); next.add(`${apptId}:${guestIndex}`)
      try { localStorage.setItem('cal_split_guests', JSON.stringify([...next].slice(-300))) } catch { /* ignore */ }
      return next
    })
  }

  // Does dragging this block move only that service (a split visit), or the guest's whole visit?
  function movesAlone(ev) {
    if (ev.kind !== 'appt') return false
    const gi = ev.item.guest_index ?? 0
    if (splitSet.has(`${ev.appt.id}:${gi}`)) return true
    return new Set(ev.appt.items.filter(it => it.active !== false && (it.guest_index ?? 0) === gi).map(it => it.tech_id)).size > 1
  }

  async function handleEventDrop(ev, col, newStart) {
    if (pick) return reload()
    const targetDate = col.date
    const targetTech = view === 'day' ? col.techId : ev.kind === 'block' ? ev.block.tech_id : ev.item.tech_id
    const dur = ev.end - ev.start
    const startAt = salonToUtc(targetDate, newStart).toISOString()
    const endAt = salonToUtc(targetDate, newStart + dur).toISOString()
    try {
      if (ev.kind === 'block') {
        await db.saveBlockedTime({ id: ev.block.id, techId: targetTech, startAt, endAt, reason: ev.block.reason })
      } else {
        // Staff choosing a different tech by hand makes it a fixed booking (no longer "Any")
        // The whole visit moves together: every service of this guest shifts by the same amount of time, and
        // the ones with the dragged tech go to the new tech (a guest's services with other techs keep their tech)
        const delta = Date.parse(startAt) - Date.parse(ev.item.start_at)
        const gi = ev.item.guest_index ?? 0
        const mine = it => it.active !== false && (it.guest_index ?? 0) === gi
        const alone = movesAlone(ev)   // split: only this service moves
        const items = ev.appt.items.map(it => {
          if (it.id === ev.item.id) return { ...it, tech_id: targetTech, start_at: startAt, end_at: endAt, flexible: !!it.flexible && targetTech === it.tech_id }
          if (alone || !mine(it)) return it
          const tech = it.tech_id === ev.item.tech_id ? targetTech : it.tech_id
          return { ...it, tech_id: tech, start_at: new Date(Date.parse(it.start_at) + delta).toISOString(), end_at: new Date(Date.parse(it.end_at) + delta).toISOString(), flexible: !!it.flexible && tech === it.tech_id }
        })
        // Optimistic: show it in the new spot right away
        setCal(c => ({ ...c, appointments: c.appointments.map(a => (a.id === ev.appt.id ? { ...a, items } : a)) }))

        const when = `${formatDateLabel(targetDate, { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatMinutes(newStart)}`
        // Warnings for a single service moved on its own: away from the tech the client asked for, a tech who doesn't do it, or isn't working then
        const warn = []
        // Advice first: group bookings and "Any professional" bookings were placed on purpose, so staff should rarely touch them
        const guestCount = new Set(ev.appt.items.filter(it => it.active !== false).map(it => it.guest_index ?? 0)).size
        if (guestCount > 1) warn.push(t.cal_wLeaveGroup)
        else if (ev.item.flexible) warn.push(t.cal_wLeaveAny)
        // A group / visit should stay close together: warn when what moved ends up 15+ minutes away from the rest of the booking
        const movedIds = new Set(items.filter(it => { const o = ev.appt.items.find(x => x.id === it.id); return o && (o.start_at !== it.start_at || o.tech_id !== it.tech_id) }).map(it => it.id))
        const rest = items.filter(it => it.active !== false && !movedIds.has(it.id))
        if (movedIds.size && rest.length) {
          const gap = Math.max(...items.filter(it => movedIds.has(it.id) && it.active !== false).map(it => {
            const s = Date.parse(it.start_at), e = Date.parse(it.end_at)
            return Math.min(...rest.map(r => Math.max(0, Date.parse(r.start_at) - e, s - Date.parse(r.end_at))))
          })) / 60000
          if (gap >= 15) warn.push(t.cal_wApart.replace('{mins}', Math.round(gap)))
        }
        if (alone) {
          const nameOf = id => allTechs.find(x => x.id === id)?.name ?? ''
          if (ev.item.tech_requested && targetTech !== ev.item.tech_id) warn.push(t.cal_spPrefers.replace('{tech}', nameOf(ev.item.tech_id)))
          const rows = techServices.filter(r => r.tech_id === targetTech)
          if (targetTech !== ev.item.tech_id && rows.length && !rows.some(r => r.service_id === ev.item.service_id)) warn.push(t.cal_wNotDo.replace('{tech}', nameOf(targetTech)).replace('{service}', ev.item.service_name || ''))
          const sh = shiftsForDate(shiftData, targetTech, targetDate).shifts.map(s => ({ start: toMinutes(s.start), end: toMinutes(s.end) }))
          if (!sh.some(s => newStart >= s.start && newStart + dur <= s.end)) warn.push(t.cal_wOutside.replace('{tech}', nameOf(targetTech)))
        }
        const confirmed = await askConfirm({
          title: t.cal_moveTitle,
          message: [t.cal_moveMsg.replace('{when}', when), ...warn].join(' '),
          confirmLabel: t.cal_moveConfirm,
        })
        if (!confirmed) { reload(); return } // revert — nothing was ever written

        const saved = await withOverlapConfirm(allowOverlap => db.moveAppointment(ev.appt.id, items, { allowOverlap }))
        if (saved) await offerClientEmail(ev.appt, 'reschedule', t.cal_emailMsg)
      }
    } catch (err) {
      setError(err.message)
    }
    reload()
  }

  function onHeaderClick(col) {
    if (view === 'day') {
      setWeekTechId(col.techId); writePref('cal_week_tech', col.techId)
      setNav({ view: 'week' })
    } else {
      setNav({ view: 'day', date: col.date })
    }
  }

  // Active appointment for the side panel (always fresh from loaded data)
  const panelAppt = panel?.apptId
    ? cal.appointments.find(a => a.id === panel.apptId) ?? alerts.find(a => a.id === panel.apptId) ?? panel.appt
    : null

  // If the open appointment isn't in the loaded range (e.g. from alerts), fetch it
  const fetchedRef = useRef(null)
  useEffect(() => {
    if (!panel?.apptId || panelAppt || fetchedRef.current === panel.apptId) return
    fetchedRef.current = panel.apptId
    db.getAppointment(panel.apptId).then(a => { if (a) setPanel(p => (p?.apptId === a.id ? { ...p, appt: a } : p)) })
  }, [panel, panelAppt])

  /**
   * After a staff change the client should hear about: ask whether to email
   * them (client emails on), or say plainly that no email went out (off), so
   * a client email is never skipped silently. No customer email → nothing.
   */
  async function offerClientEmail(appt, action, message) {
    if (!appt?.customer_email) return
    const name = appt.customer_name || ''
    if (clientEmailsOn && emailPrefs[STAFF_ACTION_EMAIL[action]] !== true) {
      // This kind of client email is switched off in Settings — say so.
      await askConfirm({
        title: t.cal_emailTitle,
        message: t.cal_emailTypeOffMsg.replace('{name}', name),
        confirmLabel: t.cal_ok,
        infoOnly: true,
      })
    } else if (clientEmailsOn) {
      const send = await askConfirm({
        title: t.cal_emailTitle,
        message: message.replace('{name}', name),
        confirmLabel: t.cal_emailSend,
        cancelLabel: t.cal_emailSkip,
      })
      if (send) db.notifyClientOf(action, appt.id).catch(err => setError(err.message))
    } else {
      await askConfirm({
        title: t.cal_emailTitle,
        message: t.cal_emailOffMsg.replace('{name}', name),
        confirmLabel: t.cal_ok,
        infoOnly: true,
      })
    }
  }

  async function offerSplitAtCheckIn(appt) {
    const o = await db.findSplitOffer(appt.id)
    if (o) setSplitOffer(o)
  }

  async function changeStatus(appt, status, extra, emailAction) {
    let ok = true
    try {
      await db.setAppointmentStatus(appt.id, status, extra)
    } catch (err) {
      ok = false
      setError(err.message)
    }
    notifyBookingAlertsChanged()
    reload()
    if (ok && status === 'arrived') offerSplitAtCheckIn(appt)
    if (ok && emailAction) {
      const msg = { cancel: t.cal_emailCancelMsg, decline: t.cal_emailDeclineMsg, approve: t.cal_emailApproveMsg }[emailAction]
      await offerClientEmail(appt, emailAction, msg)
    }
  }

  // ── Header labels ──
  const title = view === 'week'
    ? `${formatDateLabel(rangeDates[0], { month: 'short', day: 'numeric' })} – ${formatDateLabel(rangeDates[6], { month: 'short', day: 'numeric', year: 'numeric' })}`
    : formatDateLabel(date, { weekday: 'long', month: 'long', day: 'numeric' })
  const step = view === 'week' ? 7 : 1
  const alertCount = isManager ? bellList.length : 0 // new-booking alerts are for the front desk
  const hasHoursProblem = isManager && hoursProblems.length > 0

  const noHours = isManager && regPatterns ? techsWithoutHours(techs, regPatterns, today) : []

  return (
    <div>
      {noHours.length > 0 && (
        <Link to="/staff-hours" className="flex items-start gap-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 mb-3 hover:bg-red-100">
          <AlertTriangle size={20} className="text-red-600 shrink-0 mt-0.5" />
          <span className="text-sm text-red-900">
            <span className="block font-semibold">{t.td_noHours.replace('{names}', noHours.map(x => x.name).join(', '))}</span>
            <span className="block mt-0.5">{t.td_noHoursD}</span>
          </span>
        </Link>
      )}
      {pick && (
        <div className="flex items-center gap-3 rounded-xl bg-pink-50 border-2 border-pink-200 px-4 py-3 mb-3">
          <span className="flex-1 text-lg font-bold text-pink-900">{t.cal_pickHint}</span>
          <button onClick={pick.onClose} className="rounded-lg border-2 border-gray-300 bg-white px-4 py-2 text-base font-semibold text-gray-700 hover:bg-gray-100">{t.cal_pickCancel}</button>
        </div>
      )}
      {/* ── Toolbar ── */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button onClick={() => setNav({ date: today })}
          className="border border-gray-300 bg-white text-gray-700 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-gray-50">{t.cal_today}</button>
        <div className="flex items-center border border-gray-300 rounded-lg bg-white">
          <button onClick={() => setNav({ date: addDays(date, -step) })} className="p-1.5 hover:bg-gray-50 rounded-l-lg"><ChevronLeft size={18} /></button>
          <input type="date" value={date} onChange={e => e.target.value && setNav({ date: e.target.value })}
            className="text-sm px-1 py-1 border-x border-gray-200 focus:outline-none w-[132px]" />
          <button onClick={() => setNav({ date: addDays(date, step) })} className="p-1.5 hover:bg-gray-50 rounded-r-lg"><ChevronRight size={18} /></button>
        </div>
        <h1 className="text-lg font-bold text-gray-900 mr-auto">{title}</h1>

        {isManager && <div className="relative">
          <button onClick={() => setAlertsOpen(o => !o)}
            className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium border ${hasHoursProblem ? 'border-red-400 bg-red-50 text-red-700' : alertCount ? 'border-pink-300 bg-pink-50 text-pink-700' : 'border-gray-300 bg-white text-gray-600'}`}>
            {hasHoursProblem ? <AlertTriangle size={15} /> : <Bell size={15} />}
            {alertCount > 0 ? `${alertCount} ${t.cal_new}` : ''}
          </button>
          {alertsOpen && (
            <AlertsDropdown t={t} alerts={bellList} techs={allTechs} problems={hoursProblems}
              onPick={a => {
                setAlertsOpen(false)
                const prob = hoursProblems.find(p => p.appt.id === a.id)
                const d = prob ? prob.issues[0].date : a.items[0] ? utcToSalon(a.items[0].start_at).date : date
                setNav({ date: d })
                openAppointment(a.id)
              }}
              onClose={() => setAlertsOpen(false)} />
          )}
        </div>}

        <div className="flex rounded-lg overflow-hidden border border-gray-300 bg-white">
          {['day', 'week'].map(v => (
            <button key={v} onClick={() => setNav({ view: v })}
              className={`px-3 py-1.5 text-sm font-medium ${view === v ? 'bg-pink-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
              {v === 'day' ? t.cal_day : t.cal_week}
            </button>
          ))}
        </div>

        <div className="relative">
          <button type="button" onClick={() => setDisplayOpen(o => !o)} aria-expanded={displayOpen}
            className={`flex items-center gap-1.5 border rounded-lg px-3 py-1.5 text-sm ${textSize !== 'sm' || rowSize !== 'normal' ? 'border-pink-400 bg-pink-50 text-pink-800 font-semibold' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'}`}>
            <Type size={15} /> {t.cal_display}
          </button>
          {displayOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setDisplayOpen(false)} />
              <div className="absolute right-0 z-40 mt-1 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-xl flex flex-col gap-3">
                {[
                  [t.cal_textSize, TEXT_SIZES, textSize, v => { setTextSize(v); writePref(TEXT_KEY, v) }, { sm: t.cal_szSmall, md: t.cal_szMedium, lg: t.cal_szLarge, xl: t.cal_szXL }],
                  [t.cal_rowHeight, ROW_SIZES, rowSize, v => { setRowSize(v); writePref(ROW_KEY, v) }, { compact: t.cal_rowCompact, normal: t.cal_rowNormal, tall: t.cal_rowTall, xtall: t.cal_rowXTall }],
                ].map(([label, list, cur, set, names]) => (
                  <div key={label}>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{label}</p>
                    <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-gray-300">
                      {list.map(v => (
                        <button key={v} type="button" onClick={() => set(v)} aria-pressed={cur === v}
                          className={`px-1 py-2 text-xs font-semibold ${cur === v ? 'bg-pink-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{names[v]}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {view === 'day' ? (
          <button onClick={() => { const v = !showAll; setShowAll(v); writePref('cal_show_all', v ? '1' : '0') }}
            aria-pressed={!showAll} title={t.cal_scheduledOnlyT}
            className={`flex items-center gap-1.5 border rounded-lg px-3 py-1.5 text-sm ${showAll ? 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50' : 'border-pink-400 bg-pink-50 text-pink-800 font-semibold hover:bg-pink-100'}`}>
            <Users size={15} /> {t.cal_scheduledOnly}
          </button>
        ) : (
          <select value={weekTech?.id ?? ''} onChange={e => { setWeekTechId(e.target.value); writePref('cal_week_tech', e.target.value) }}
            className="border border-gray-300 bg-white rounded-lg px-2 py-1.5 text-sm">
            {weekTech && !weekTech.is_active && <option value={weekTech.id}>{weekTech.name} ({t.ar_archived})</option>}
            {techs.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}

        {isManager && !pick && (
          <button onClick={() => setWalkIn(true)}
            className="flex items-center gap-1.5 border border-pink-300 bg-white text-pink-700 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-pink-50">
            <Footprints size={16} /> <span className="hidden sm:inline">{t.wi_button}</span>
          </button>
        )}

        {isManager && !pick && waitlistOn && (
          <button onClick={() => setWaitlistOpen(true)}
            className="flex items-center gap-1.5 border border-pink-300 bg-white text-pink-700 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-pink-50">
            <BellRing size={16} /> <span className="hidden sm:inline">{t.wl_btn}</span>
          </button>
        )}

        {role === 'owner' && !pick && (
          <button onClick={() => setApptImport(true)} title="Import appointments from CRM"
            className="flex items-center gap-1.5 border border-gray-300 bg-white text-gray-600 rounded-lg px-3 py-1.5 text-sm hover:bg-gray-50">
            <FileUp size={16} /> <span className="hidden sm:inline">Import from CRM</span>
          </button>
        )}

        {!pick && <button
          onClick={() => setPanel({ mode: 'new', defaults: { date: view === 'week' ? date : date, startMin: defaultStart(today, date), techId: view === 'week' ? weekTech?.id : (isManager ? '' : myTechId) } })}
          className="flex items-center gap-1.5 bg-pink-600 text-white rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-pink-700">
          <Plus size={16} /> <span className="hidden sm:inline">{t.cal_newAppt}</span>
        </button>}
      </div>

      <StatusLegend t={t} cleanup={cleanup} tbdEvents={tbdEvents} onOpen={openAppointment} />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2 mb-3 flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="opacity-60 hover:opacity-100">✕</button>
        </div>
      )}

      {loading && techs.length === 0 ? (
        <div className="text-center py-16 text-sm text-gray-400">{t.cal_loading}</div>
      ) : techs.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-500">{t.cal_noTechs}</div>
      ) : (
        <CalendarGrid
          columns={columns}
          events={events}
          priceTbdLabel={t.cal_priceTbd}
          newLabel={t.cal_newClient}
          newTitle={t.cal_newClientT}
          anyLabel={t.cal_anyTag}
          anyTitle={t.cal_anyTagT}
          startMin={startMin}
          endMin={endMin}
          today={today}
          scrollToMin={scrollToMin}
          onSlotClick={handleSlotClick}
          isSolo={movesAlone}
          textSize={textSize}
          rowSize={rowSize}
          onEventClick={handleEventClick}
          onEventDrop={handleEventDrop}
          onHeaderClick={onHeaderClick}
        />
      )}

      {/* ── Slot menu ── */}
      {slotMenu && (
        <div className="fixed inset-0 z-40" onClick={() => setSlotMenu(null)}>
          <div
            className="absolute bg-white rounded-xl shadow-xl border border-gray-200 py-1 w-56"
            style={{ left: Math.min(slotMenu.x, window.innerWidth - 232), top: Math.min(slotMenu.y, window.innerHeight - 160) }}
            onClick={e => e.stopPropagation()}
          >
            <p className="px-3 py-1.5 text-xs text-gray-500 border-b border-gray-100">
              {formatMinutes(slotMenu.minutes)} · {techs.find(x => x.id === slotMenu.col.techId)?.name}
            </p>
            <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50"
              onClick={() => {
                const d = { date: slotMenu.col.date, startMin: slotMenu.minutes, techId: slotMenu.col.techId }
                // Big-button menu as an overlay when the walk-in checkout is on; the detailed form is the second choice
                if (walkinOn) setBigBook(d); else setPanel({ mode: 'new', defaults: d })
                setSlotMenu(null)
              }}>
              <CalendarPlus size={15} className="text-pink-600" /> {t.cal_newAppt}
            </button>
            {walkinOn && (
              <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50"
                onClick={() => { setPanel({ mode: 'new', defaults: { date: slotMenu.col.date, startMin: slotMenu.minutes, techId: slotMenu.col.techId } }); setSlotMenu(null) }}>
                <CalendarPlus size={15} className="text-gray-500" /> {t.cal_fullForm}
              </button>
            )}
            <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50"
              onClick={() => { setBlockModal({ defaults: { date: slotMenu.col.date, startMin: slotMenu.minutes, techId: slotMenu.col.techId } }); setSlotMenu(null) }}>
              <Ban size={15} className="text-gray-500" /> {t.cal_blockTime}
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50"
              onClick={() => { setBlockModal({ lunch: true, defaults: { date: slotMenu.col.date, startMin: slotMenu.minutes, techId: slotMenu.col.techId } }); setSlotMenu(null) }}>
              <Utensils size={15} className="text-amber-600" /> {t.cal_addLunch}
            </button>
          </div>
        </div>
      )}

      {/* ── Side panel ── */}
      {panel && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setPanel(null)}>
          <div className="bg-white w-full sm:w-[460px] h-full shadow-2xl" onClick={e => e.stopPropagation()}>
            {panel.mode === 'view' && panelAppt && (
              <AppointmentDetails
                t={t}
                appt={panelAppt}
                isNewClient={!!panelAppt.client_id && newClientIds.has(panelAppt.client_id)}
                techs={allTechs}
                isManager={isManager}
                canEdit={canEditAppt(panelAppt)}
                onClose={() => setPanel(null)}
                onEdit={() => setPanel({ mode: 'edit', apptId: panelAppt.id, appt: panelAppt })}
                onStatus={s => changeStatus(panelAppt, s)}
                onChanged={reload}
                onApprove={() => changeStatus(panelAppt, 'booked', { approve: true, seen_by_staff: true }, 'approve')}
                onDecline={() => { const a = panelAppt; setPanel(null); return changeStatus(a, 'cancelled', { cancel_reason: 'Declined by salon' }, 'decline') }}
                onCancelAppt={reason => { const a = panelAppt; setPanel(null); return changeStatus(a, 'cancelled', { cancel_reason: reason || null }, 'cancel') }}
                onCheckout={() => navigate(`${walkinOn ? '/checkout' : '/slips/new'}?appointment=${panelAppt.id}`)}
                onSetPrice={async (itemId, price) => { await db.setAppointmentItemPrice(panelAppt.id, itemId, price); reload() }}
                onChangeRequestHandled={isManager ? async () => { await db.markChangeRequestHandled(panelAppt.id); notifyBookingAlertsChanged(); reload() } : null}
                quickPricesFor={serviceId => quickPricesOf(services.find(s => s.id === serviceId))}
                hoursIssues={problemByItem}
                onSplitService={isManager ? gi => { markSplit(panelAppt.id, gi); toast(t.cal_splitMarked) } : null}
                onSplit={isManager ? async (guestIndex, who) => {
                  await db.splitBookingGuest(panelAppt.id, guestIndex, who)
                  toast(t.cal_splitDone.replace('{name}', who.name || t.cal_walkIn))
                  reload()
                } : null}
              />
            )}
            {panel.mode === 'view' && !panelAppt && (
              <div className="p-10 text-center text-sm text-gray-400">{t.cal_loading}</div>
            )}
            {(panel.mode === 'new' || panel.mode === 'edit') && (
              <AppointmentForm
                showFair={role === 'owner'}
                t={t}
                appt={panel.mode === 'edit' ? panel.appt : null}
                defaults={panel.defaults ?? {}}
                techs={techs}
                archivedTechs={archivedTechs}
                services={services}
                techServices={techServices}
                isManager={isManager}
                myTechId={myTechId}
                maxGroupSize={maxGroupSize}
                cleanup={cleanup}
                withOverlapConfirm={withOverlapConfirm}
                onCancel={() => setPanel(panel.mode === 'edit' ? { mode: 'view', apptId: panel.apptId } : null)}
                onSaved={id => {
                  reload()
                  setPanel({ mode: 'view', apptId: id })
                }}
              />
            )}
          </div>
        </div>
      )}

      {bigBook && (
        <BigWindow>
          <Checkout slot={bigBook} onClose={() => setBigBook(null)}
            onDetailed={() => { const d = bigBook; setBigBook(null); setPanel({ mode: 'new', defaults: d }) }}
            onBooked={row => { setBigBook(null); reload(); setPanel({ mode: 'view', apptId: row.id }) }} />
        </BigWindow>
      )}

      {splitOffer && (
        <SplitServiceDialog offer apptId={splitOffer.apptId} guestIndex={splitOffer.guestIndex}
          onClose={() => setSplitOffer(null)} onDone={() => { setSplitOffer(null); toast(t.cal_spDone); reload() }} />
      )}

      {walkIn && (
        <WalkInModal
          t={t}
          today={today}
          techs={techs}
          services={services}
          techServices={techServices}
          cleanup={cleanup}
          onClose={() => setWalkIn(false)}
          onBooked={id => {
            setWalkIn(false)
            setNav({ date: today, view: 'day' })
            reload()
            setPanel({ mode: 'view', apptId: id })
          }}
        />
      )}

      {waitlistOpen && (
        <WaitlistModal t={t} today={today} lastDate={addDays(today, 365)} techs={techs} services={services} techServices={techServices} onClose={() => setWaitlistOpen(false)} />
      )}

      {apptImport && (
        <AppointmentImportModal
          onClose={() => setApptImport(false)}
          onDone={firstDate => {
            setApptImport(false)
            // New techs/services/hours: reload everything
            window.location.assign(`/calendar${firstDate ? `?date=${firstDate}` : ''}`)
          }}
        />
      )}

      {blockModal && (
        <BlockTimeModal
          t={t}
          block={blockModal.block ?? null}
          lunch={Boolean(blockModal.lunch)}
          lunchMin={lunchMin}
          defaults={blockModal.defaults ?? {}}
          techs={techs}
          isManager={isManager}
          myTechId={myTechId}
          onClose={() => setBlockModal(null)}
          onSaved={() => { setBlockModal(null); reload() }}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          cancelLabel={confirmState.cancelLabel ?? t.cal_cancel}
          infoOnly={confirmState.infoOnly}
          onConfirm={() => { confirmState.resolve(true); setConfirmState(null) }}
          onCancel={() => { confirmState.resolve(false); setConfirmState(null) }}
        />
      )}
    </div>
  )
}

/** Left-strip colours = status. Background colours just group one booking. */
function StatusLegend({ t, cleanup, tbdEvents = [], onOpen }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3 text-xs text-gray-600">
      {['pending', 'booked', 'arrived', 'started', 'completed', 'no_show'].map(s => (
        <span key={s} className="flex items-center gap-1.5">
          <span className="w-1 h-3.5 rounded-full" style={{ background: STATUS_STYLE[s].border }} />
          {t[`cal_status_${s}`]}
        </span>
      ))}
      {tbdEvents.length > 0 && (
        <button type="button" onClick={() => onOpen(tbdEvents[0].appt.id)} title={t.cal_priceTbd}
          className="ml-auto flex items-center gap-1 rounded-full bg-red-50 border border-red-200 text-red-700 font-semibold px-2.5 py-0.5 hover:bg-red-100">
          <AlertCircle size={12} /> {t.cal_needPrice.replace('{n}', tbdEvents.length)}
        </button>
      )}
      {cleanup > 0 && (
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-2.5 rounded-sm border border-gray-300" style={{ backgroundImage: CLEANUP_HATCH }} />
          {t.cal_cleanup.replace('{n}', cleanup)}
        </span>
      )}
    </div>
  )
}

/** Default start time for "New appointment": next quarter hour today, else 10am. */
function defaultStart(today, date) {
  if (date !== today) return 10 * 60
  const now = salonNowMinutes()
  return Math.min(Math.ceil(now / 15) * 15, 22 * 60)
}

function AlertsDropdown({ t, alerts, techs, problems = [], onPick, onClose }) {
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="absolute right-0 z-40 mt-1 w-80 max-w-[calc(100vw-32px)] bg-white rounded-xl shadow-xl border border-gray-200 overflow-hidden">
        <p className="px-4 py-2.5 text-sm font-semibold text-gray-800 border-b border-gray-100">{t.cal_alertsTitle}</p>
        {alerts.length === 0 && <p className="px-4 py-6 text-sm text-gray-400 text-center">{t.cal_noAlerts}</p>}
        <div className="max-h-96 overflow-y-auto">
          {alerts.map(a => {
            const first = a.items[0]
            const s = first ? utcToSalon(first.start_at) : null
            const style = STATUS_STYLE[a.status] ?? STATUS_STYLE.booked
            const techNames = [...new Set(a.items.map(it => techs.find(x => x.id === it.tech_id)?.name).filter(Boolean))].join(', ')
            const prob = problems.find(p => p.appt.id === a.id)?.issues[0]
            return (
              <button key={a.id} onClick={() => onPick(a)} className={`w-full text-left px-4 py-3 border-b border-gray-50 flex gap-3 ${prob ? 'bg-red-50 hover:bg-red-100' : 'hover:bg-gray-50'}`}>
                {prob ? <AlertTriangle size={14} className="mt-1 shrink-0 text-red-600" /> : <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${style.dot}`} />}
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-2">
                    <span className="font-medium text-gray-900 truncate">{a.customer_name}</span>
                    <span className="text-xs text-gray-500 shrink-0">{totalLabel(a.items, fmt)}</span>
                  </span>
                  {s && <span className="block text-xs text-gray-600">{formatDateLabel(s.date)} · {formatMinutes(s.minutes)}</span>}
                  <span className="block text-xs text-gray-400 truncate">{a.items.map(it => it.service_name).join(', ')}{techNames ? ` · ${techNames}` : ''}</span>
                  {prob && <span className="block text-xs font-semibold text-red-700 mt-0.5">{t.hp_row.replace('{tech}', techs.find(x => x.id === prob.techId)?.name ?? '').replace('{reason}', t[`hp_reason_${prob.kind}`] ?? prob.kind)}</span>}
                  {hasOpenChangeRequest(a) && <span className="block text-xs font-medium text-amber-700 mt-0.5 truncate">{t.cal_changeRequested}: “{a.change_request}”</span>}
                  {a.status === 'pending' && <span className="block text-xs font-medium text-amber-700 mt-0.5">{t.cal_status_pending}</span>}
                  {a.status === 'cancelled' && <span className="block text-xs font-medium text-red-600 mt-0.5">{t.cal_cancelledByClient}</span>}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
