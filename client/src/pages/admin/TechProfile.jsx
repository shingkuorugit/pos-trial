import { useState, useEffect, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { confirmHoursChange } from '../../lib/hoursWarning.js'
import { patternsAfterSave, patternsAfterEnd } from '../../utils/hoursProblems.mjs'
import { torontoToday, fmt } from '../../utils/calculations.js'
import {
  TECH_COLORS, techColor, patternForDate, formatShifts, shiftMinutes, formatHours,
  validateShifts, formatDateLabel, formatDuration, DEFAULT_SHIFT,
} from '../../utils/schedule.mjs'
import ShiftEditor from '../../components/booking/ShiftEditor.jsx'
import { useLanguage } from '../../context/LanguageContext'
import { fill } from '../../utils/adminTranslations.js'
import { ChevronLeft, User, Scissors, CalendarDays, Plane, Plus, Trash2, Copy } from 'lucide-react'
import ArchiveTechDialog from '../../components/ArchiveTechDialog.jsx'
import Switch from '../../components/Switch.jsx'
import SaveBar, { useSaveGroup } from '../../components/SaveBar.jsx'
import { nameCase } from '../../utils/textCase.mjs'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

function Card({ icon: Icon, title, desc, action, children }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Icon size={16} /> {title}</h2>
          {desc && <p className="text-xs text-gray-500 mt-1">{desc}</p>}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  )
}

function useFlash() {
  const { t } = useLanguage()
  const [state, setState] = useState({ saving: false, saved: false, error: '' })
  async function run(fn) {
    setState({ saving: true, saved: false, error: '' })
    try {
      await fn()
      setState({ saving: false, saved: true, error: '' })
      setTimeout(() => setState(s => ({ ...s, saved: false })), 2000)
    } catch (err) {
      setState({ saving: false, saved: false, error: err.message || t.ad_saveFailed })
    }
  }
  return [state, run]
}

export default function TechProfile() {
  const { id } = useParams()
  const { t } = useLanguage()
  const today = torontoToday()

  const [loading,  setLoading]  = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [tech,     setTech]     = useState(null)
  const [services, setServices] = useState([])
  const [qualified, setQualified] = useState(new Set())
  const [patterns, setPatterns] = useState([])
  const [timeOff,  setTimeOff]  = useState([])
  const group = useSaveGroup() // one floating Save bar for the profile, services and hours cards

  useEffect(() => {
    Promise.all([
      db.getTechs(), db.getServices(), db.getTechServices(), db.getShiftPatterns(id), db.getTimeOff(id, today),
    ]).then(([techs, svcs, tsv, pats, off]) => {
      const idx = techs.findIndex(x => x.id === id)
      if (idx === -1) { setNotFound(true); setLoading(false); return }
      setTech(techs[idx])
      setServices(svcs.filter(s => s.is_active))
      setQualified(new Set(tsv.filter(r => r.tech_id === id).map(r => r.service_id)))
      setPatterns(pats)
      setTimeOff(off)
      setLoading(false)
    })
  }, [id, today])

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>
  if (notFound) return <div className="text-center py-16 text-sm text-gray-500">{t.tp_notFound} <Link to="/admin/techs" className="text-pink-600">{t.tp_back}</Link></div>

  return (
    <div className="max-w-3xl mx-auto">
      <Link to="/admin/techs" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
        <ChevronLeft size={16} /> {t.ad_linkTechs}
      </Link>
      <div className="flex items-center gap-3 mb-6">
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold text-gray-800"
          style={{ background: techColor(tech) }}
        >
          {tech.name.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{tech.name}</h1>
          {!tech.is_active && <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full">{t.ar_archived}</span>}
          <p className="text-xs mt-1 flex flex-wrap gap-x-3">
            <Link to="/staff-hours" className="text-pink-600 hover:underline">{t.link_weekHours}</Link>
            <Link to="/admin/logins" className="text-pink-600 hover:underline">{t.link_logins}</Link>
            <Link to="/admin/services" className="text-pink-600 hover:underline">{t.link_servicesMenu}</Link>
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-5">
        <DetailsCard tech={tech} onSaved={setTech} report={group.report} />
        <ServicesCard techId={id} services={services} qualified={qualified} onSaved={setQualified} report={group.report} />
        <ShiftsCard
          report={group.report}
          techId={id}
          today={today}
          patterns={patterns}
          onSaved={async () => setPatterns(await db.getShiftPatterns(id))}
        />
        <TimeOffCard techId={id} today={today} timeOff={timeOff} setTimeOff={setTimeOff} />
      </div>

      <SaveBar dirty={group.dirty} count={group.count} saving={group.saving} saved={group.saved} error={group.error}
        onSave={group.saveAll} onDiscard={group.discardAll} />
    </div>
  )
}

// ── Details ─────────────────────────────────────────────────────────────────
function detailsForm(tech) {
  return {
    name: tech.name,
    commission: String((tech.commission_pct * 100).toFixed(1)),
    bookable_online: tech.bookable_online ?? true,
    calendar_color: techColor(tech),
    bio: tech.bio ?? '',
    station: tech.station ?? '',
  }
}

function DetailsCard({ tech, onSaved, report }) {
  const { t } = useLanguage()
  const [form, setForm] = useState(() => detailsForm(tech))
  const dirty = JSON.stringify(form) !== JSON.stringify(detailsForm(tech))
  const [archiving, setArchiving] = useState(false)

  async function restore() {
    await db.setTechArchived(tech.id, false)
    onSaved({ ...tech, is_active: true })
  }

  async function save() {
      if (!form.name.trim()) throw new Error(t.ad_nameReq)
      const pct = parseFloat(form.commission)
      if (isNaN(pct) || pct < 0 || pct > 100) throw new Error(t.tp_commRange)
      const patch = {
        name: form.name.trim(),
        commission_pct: pct / 100,
        bookable_online: form.bookable_online,
        calendar_color: form.calendar_color,
        bio: form.bio.trim() || null,
        station: form.station.trim() || null,
      }
      await db.updateTech(tech.id, patch)
      onSaved({ ...tech, ...patch })
      setForm(detailsForm({ ...tech, ...patch }))
  }
  useEffect(() => { report('details', dirty, save, () => setForm(detailsForm(tech))) })

  return (
    <Card icon={User} title={t.tp_profile}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_name}</label>
          <input value={form.name} onChange={e => setForm(f => ({ ...f, name: nameCase(e.target.value) }))} className={`${INPUT} w-full`} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_comm}</label>
          <input type="number" step="0.1" min="0" max="100" value={form.commission}
            onChange={e => setForm(f => ({ ...f, commission: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_station}</label>
          <input value={form.station} maxLength={60} placeholder={t.tp_stationPh}
            onChange={e => setForm(f => ({ ...f, station: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_bio}</label>
          <input value={form.bio} maxLength={120} placeholder={t.tp_bioPh}
            onChange={e => setForm(f => ({ ...f, bio: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-2">{t.tp_color}</label>
          <div className="flex flex-wrap gap-2">
            {TECH_COLORS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setForm(f => ({ ...f, calendar_color: c }))}
                className={`w-8 h-8 rounded-full border-2 ${form.calendar_color === c ? 'border-gray-800' : 'border-transparent'}`}
                style={{ background: c }}
                title={c}
              />
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={form.bookable_online} onChange={e => setForm(f => ({ ...f, bookable_online: e.target.checked }))} className="rounded" />
          {t.tp_bookable}
        </label>
        <p className="text-[11px] text-gray-500 -mt-2 sm:col-span-2 ml-6">{t.hint_techBookable}</p>
      </div>
      <div className="border-t border-gray-100 mt-4 pt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Switch on={tech.is_active} title={tech.is_active ? t.ar_archive : t.ar_restoreT}
            onChange={next => (next ? restore() : setArchiving(true))} />
          <span className="text-sm text-gray-700">{tech.is_active ? t.staff_activeBadge : t.ar_archivedNote}</span>
        </div>
      </div>
      {archiving && (
        <ArchiveTechDialog tech={tech} onClose={() => setArchiving(false)}
          onDone={() => { setArchiving(false); onSaved({ ...tech, is_active: false }) }} />
      )}
    </Card>
  )
}

// ── Services ────────────────────────────────────────────────────────────────
function ServicesCard({ techId, services, qualified, onSaved, report }) {
  const { t } = useLanguage()
  const [ids, setIds] = useState(new Set(qualified))
  const shown = new Set(services.map(s => s.id))
  const dirty = services.some(s => ids.has(s.id) !== qualified.has(s.id))
  const categories = [...new Set(services.map(s => s.category))].sort()

  function toggle(sid) {
    setIds(s => { const n = new Set(s); n.has(sid) ? n.delete(sid) : n.add(sid); return n })
  }
  function setCategory(cat, on) {
    setIds(s => {
      const n = new Set(s)
      services.filter(x => x.category === cat).forEach(x => (on ? n.add(x.id) : n.delete(x.id)))
      return n
    })
  }

  async function save() {
      // Keep qualifications for inactive services (not shown here)
      const activeIds = new Set(services.map(s => s.id))
      const hidden = [...qualified].filter(sid => !activeIds.has(sid))
      const all = [...new Set([...ids, ...hidden])]
      await db.setTechServices(techId, all)
      onSaved(new Set(all))
      setIds(new Set(all))
  }
  useEffect(() => { report('services', dirty, save, () => setIds(new Set(qualified))) })

  return (
    <Card
      icon={Scissors}
      title={t.tp_services}
      desc={fill(t.tp_servicesD, { a: [...ids].filter(i => shown.has(i)).length, b: services.length })}
    >
      <div className="flex flex-col gap-4">
        {categories.map(cat => {
          const list = services.filter(s => s.category === cat)
          const allOn = list.every(s => ids.has(s.id))
          return (
            <div key={cat}>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{cat}</p>
                <button type="button" onClick={() => setCategory(cat, !allOn)} className="text-xs text-pink-600 hover:underline">
                  {allOn ? t.ad_clear : t.ad_selectAll}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {list.map(s => (
                  <label key={s.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-sm">
                    <input type="checkbox" checked={ids.has(s.id)} onChange={() => toggle(s.id)} className="rounded" />
                    <span className="flex-1 text-gray-800">{s.name}</span>
                    <span className="text-xs text-gray-400">{formatDuration(s.duration_min ?? 30)} · {s.price > 0 ? fmt(s.price) : '—'}</span>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
        {categories.length === 0 && <p className="text-sm text-gray-400">{t.ad_noServices}</p>}
      </div>
    </Card>
  )
}

// ── Regular shifts ──────────────────────────────────────────────────────────
function patternToGrid(pattern, weeks) {
  // grid[week-1][day-1] = [{start,end}]
  const grid = Array.from({ length: weeks }, () => Array.from({ length: 7 }, () => []))
  for (const s of pattern?.shifts ?? []) {
    const w = (s.week ?? 1) - 1
    if (w < weeks && s.day >= 1 && s.day <= 7) grid[w][s.day - 1].push({ start: s.start, end: s.end })
  }
  return grid
}

function ShiftsCard({ techId, today, patterns, onSaved, report }) {
  const { t } = useLanguage()
  const current = patternForDate(patterns, techId, today)
  const upcoming = patterns.filter(p => p.start_date > today)

  const [editing, setEditing] = useState(false)
  const [repeatWeeks, setRepeatWeeks] = useState(current?.repeat_weeks ?? 1)
  const [startDate, setStartDate] = useState(today)
  const [grid, setGrid] = useState(() => patternToGrid(current, 4))
  const [activeWeek, setActiveWeek] = useState(0)
  const [state, run] = useFlash()
  const [startSnap, setStartSnap] = useState('') // editor contents when opened, to tell if anything changed
  const snap = JSON.stringify([repeatWeeks, startDate, grid])
  const dirty = editing && snap !== startSnap

  function startEditing() {
    const base = upcoming[upcoming.length - 1] ?? current
    setRepeatWeeks(base?.repeat_weeks ?? 1)
    setGrid(patternToGrid(base, 4))
    setStartDate(today)
    setActiveWeek(0)
    setStartSnap(JSON.stringify([base?.repeat_weeks ?? 1, today, patternToGrid(base, 4)]))
    setEditing(true)
  }

  function setDay(week, dayIdx, shifts) {
    setGrid(g => g.map((w, wi) => (wi !== week ? w : w.map((d, di) => (di === dayIdx ? shifts : d)))))
  }

  function copyToAllDays(week, dayIdx) {
    const src = grid[week][dayIdx]
    setGrid(g => g.map((w, wi) => (wi !== week ? w : w.map((d, di) => (di === dayIdx || d.length === 0 ? d : src.map(s => ({ ...s })))))))
  }

  async function save() {
      for (let w = 0; w < repeatWeeks; w++) {
        for (let d = 0; d < 7; d++) {
          const err = validateShifts(grid[w][d])
          if (err) throw new Error(fill(t.tp_weekErr, { w: w + 1, day: t.ad_weekdays[d], err }))
        }
      }
      if (!startDate) throw new Error(t.tp_chooseStart)
      const shifts = []
      for (let w = 0; w < repeatWeeks; w++) {
        for (let d = 0; d < 7; d++) {
          for (const s of grid[w][d]) shifts.push({ week: w + 1, day: d + 1, start: s.start, end: s.end })
        }
      }
      const change = { startDate, repeatWeeks, shifts }
      if (!await confirmHoursChange(sd => ({ ...sd, patterns: patternsAfterSave(sd.patterns, techId, change) }), t)) throw new Error(t.hp_notSaved)
      await db.saveShiftPattern(techId, change)
      await onSaved()
      setEditing(false)
  }
  useEffect(() => { report('shifts', dirty, save, () => setEditing(false)) })

  async function clearShifts() {
    if (!confirm(t.tp_confirmClear)) return
    await run(async () => {
      if (!await confirmHoursChange(sd => ({ ...sd, patterns: patternsAfterEnd(sd.patterns, techId, today) }), t)) throw new Error(t.hp_notSaved)
      await db.endShiftPatterns(techId, today)
      await onSaved()
      setEditing(false)
    })
  }

  // ── Read-only summary ──
  if (!editing) {
    const summaryPattern = current
    const weeksToShow = summaryPattern?.repeat_weeks ?? 1
    const summaryGrid = patternToGrid(summaryPattern, weeksToShow)
    return (
      <Card
        icon={CalendarDays}
        title={t.tp_regular}
        desc={t.tp_regularD}
        action={
          <button type="button" onClick={startEditing}
            className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm font-medium hover:bg-gray-50">
            {summaryPattern ? t.tp_edit : t.tp_setShifts}
          </button>
        }
      >
        {!summaryPattern ? (
          <p className="text-sm text-gray-400">{t.tp_noShifts}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {summaryPattern.repeat_weeks > 1 && (
              <p className="text-xs text-gray-500">
                {fill(t.tp_repeats, { n: summaryPattern.repeat_weeks, d: formatDateLabel(summaryPattern.start_date) })}
              </p>
            )}
            {summaryGrid.map((week, wi) => (
              <div key={wi}>
                {weeksToShow > 1 && <p className="text-xs font-semibold text-gray-600 mb-1">{fill(t.ad_week, { n: wi + 1 })}</p>}
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
                  {week.map((shifts, di) => (
                    <div key={di} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="w-24 font-medium text-gray-700">{t.ad_weekdays[di]}</span>
                      <span className={`flex-1 ${shifts.length ? 'text-gray-800' : 'text-gray-400'}`}>
                        {shifts.length ? formatShifts(shifts) : t.ad_notWorking}
                      </span>
                      {shifts.length > 0 && <span className="text-xs text-gray-400">{formatHours(shiftMinutes(shifts))}</span>}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-500 mt-1 text-right">
                  {fill(t.ad_total, { h: formatHours(week.reduce((sum, d) => sum + shiftMinutes(d), 0)) })}
                </p>
              </div>
            ))}
          </div>
        )}
        {upcoming.length > 0 && (
          <p className="text-xs text-blue-700 bg-blue-50 rounded-lg px-3 py-2 mt-3">
            {fill(t.tp_newStart, { d: formatDateLabel(upcoming[0].start_date, { weekday: 'long', month: 'long', day: 'numeric' }) })}
          </p>
        )}
      </Card>
    )
  }

  // ── Editor ──
  const week = grid[activeWeek]
  return (
    <Card
      icon={CalendarDays}
      title={t.tp_editRegular}
      action={
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(false)}
            className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.ad_cancel}</button>
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_schedType}</label>
          <select value={repeatWeeks} onChange={e => { setRepeatWeeks(+e.target.value); setActiveWeek(0) }} className={`${INPUT} w-full`}>
            <option value={1}>{t.tp_everyWeek}</option>
            {[2, 3, 4].map(n => <option key={n} value={n}>{fill(t.tp_everyN, { n })}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.tp_startFrom}</label>
          <input type="date" value={startDate} min={today} onChange={e => setStartDate(e.target.value)} className={`${INPUT} w-full`} />
          {repeatWeeks > 1 && <p className="text-xs text-gray-400 mt-1">{t.tp_week1}</p>}
        </div>
      </div>

      {repeatWeeks > 1 && (
        <div className="flex gap-1 mb-3">
          {Array.from({ length: repeatWeeks }, (_, i) => (
            <button key={i} type="button" onClick={() => setActiveWeek(i)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${activeWeek === i ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {fill(t.ad_week, { n: i + 1 })}
            </button>
          ))}
        </div>
      )}

      <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
        {week.map((shifts, di) => (
          <div key={di} className="flex flex-col sm:flex-row sm:items-start gap-2 px-3 py-3">
            <label className="flex items-center gap-2 w-32 shrink-0 pt-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={shifts.length > 0}
                onChange={e => setDay(activeWeek, di, e.target.checked ? [{ ...DEFAULT_SHIFT }] : [])}
                className="rounded"
              />
              <span className="text-sm font-medium text-gray-700">{t.ad_weekdays[di]}</span>
            </label>
            <div className="flex-1">
              {shifts.length > 0
                ? <ShiftEditor shifts={shifts} onChange={s => setDay(activeWeek, di, s)} compact />
                : <p className="text-sm text-gray-400 pt-1.5">{t.ad_notWorking}</p>}
            </div>
            {shifts.length > 0 && (
              <button type="button" onClick={() => copyToAllDays(activeWeek, di)}
                className="flex items-center gap-1 text-xs text-gray-500 hover:text-pink-600 pt-2 shrink-0"
                title={t.tp_copyWorkT}>
                <Copy size={12} /> {t.tp_copyWork}
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between mt-3">
        <button type="button" onClick={clearShifts} className="text-xs text-red-600 hover:underline">{t.tp_removeAll}</button>
        <p className="text-xs text-gray-500">{fill(t.ad_total, { h: formatHours(week.reduce((sum, d) => sum + shiftMinutes(d), 0)) })}</p>
      </div>
      {state.error && <p className="text-sm text-red-600 mt-3">{state.error}</p>}
    </Card>
  )
}

// ── Time off ────────────────────────────────────────────────────────────────
function TimeOffCard({ techId, today, timeOff, setTimeOff }) {
  const { t } = useLanguage()
  const [form, setForm] = useState({ startDate: '', endDate: '', reason: '' })
  const [error, setError] = useState('')
  const sorted = useMemo(() => [...timeOff].sort((a, b) => a.start_date.localeCompare(b.start_date)), [timeOff])

  async function add(e) {
    e.preventDefault()
    setError('')
    const endDate = form.endDate || form.startDate
    if (!form.startDate) { setError(t.ad_pickStart); return }
    if (endDate < form.startDate) { setError(t.ad_endBefore); return }
    try {
      const added = { tech_id: techId, start_date: form.startDate, end_date: endDate, reason: form.reason || null }
      if (!await confirmHoursChange(sd => ({ ...sd, timeOff: [...sd.timeOff, added] }), t)) return
      const row = await db.addTimeOff({ techId, startDate: form.startDate, endDate, reason: form.reason })
      setTimeOff(list => [...list, row])
      setForm({ startDate: '', endDate: '', reason: '' })
    } catch (err) {
      setError(err.message)
    }
  }

  async function remove(rowId) {
    await db.deleteTimeOff(rowId)
    setTimeOff(list => list.filter(r => r.id !== rowId))
  }

  const label = d => formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <Card icon={Plane} title={t.tp_timeOff} desc={t.tp_timeOffD}>
      {sorted.length > 0 && (
        <div className="flex flex-col gap-2 mb-4">
          {sorted.map(r => (
            <div key={r.id} className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-lg text-sm">
              <div>
                <span className="font-medium text-gray-800">
                  {label(r.start_date)}{r.end_date !== r.start_date && <> – {label(r.end_date)}</>}
                </span>
                {r.reason && <span className="text-gray-500"> · {r.reason}</span>}
              </div>
              <button type="button" onClick={() => remove(r.id)} className="text-gray-400 hover:text-red-500"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <div>
          <label className="block text-xs text-gray-500 mb-1">{t.ad_from}</label>
          <input type="date" value={form.startDate} min={today} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} className={INPUT} />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">{t.ad_toOpt}</label>
          <input type="date" value={form.endDate} min={form.startDate || today} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} className={INPUT} />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs text-gray-500 mb-1">{t.ad_reason}</label>
          <input value={form.reason} placeholder={t.tp_vacationPh} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <button type="submit" className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
          <Plus size={15} /> {t.ad_add}
        </button>
      </form>
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </Card>
  )
}
