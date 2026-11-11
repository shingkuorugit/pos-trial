import { useState, useEffect, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db } from '../../lib/db.js'
import { torontoToday, fmt } from '../../utils/calculations.js'
import {
  WEEKDAYS, TECH_COLORS, techColor, patternForDate, formatShifts, shiftMinutes, formatHours,
  validateShifts, formatDateLabel, formatDuration, DEFAULT_SHIFT,
} from '../../utils/schedule.mjs'
import ShiftEditor from '../../components/booking/ShiftEditor.jsx'
import { ChevronLeft, Check, User, Scissors, CalendarDays, Plane, Plus, Trash2, Copy } from 'lucide-react'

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

function SaveButton({ onClick, saving, saved, label = 'Save' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={saving}
      className="flex items-center justify-center gap-1.5 bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50 min-w-[96px]"
    >
      {saved ? <><Check size={15} /> Saved</> : saving ? 'Saving…' : label}
    </button>
  )
}

function useFlash() {
  const [state, setState] = useState({ saving: false, saved: false, error: '' })
  async function run(fn) {
    setState({ saving: true, saved: false, error: '' })
    try {
      await fn()
      setState({ saving: false, saved: true, error: '' })
      setTimeout(() => setState(s => ({ ...s, saved: false })), 2000)
    } catch (err) {
      setState({ saving: false, saved: false, error: err.message || 'Failed to save' })
    }
  }
  return [state, run]
}

export default function TechProfile() {
  const { id } = useParams()
  const today = torontoToday()

  const [loading,  setLoading]  = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [tech,     setTech]     = useState(null)
  const [services, setServices] = useState([])
  const [qualified, setQualified] = useState(new Set())
  const [patterns, setPatterns] = useState([])
  const [timeOff,  setTimeOff]  = useState([])

  useEffect(() => {
    Promise.all([
      db.getTechs(), db.getServices(), db.getTechServices(), db.getShiftPatterns(id), db.getTimeOff(id, today),
    ]).then(([techs, svcs, tsv, pats, off]) => {
      const idx = techs.findIndex(t => t.id === id)
      if (idx === -1) { setNotFound(true); setLoading(false); return }
      setTech(techs[idx])
      setServices(svcs.filter(s => s.is_active))
      setQualified(new Set(tsv.filter(r => r.tech_id === id).map(r => r.service_id)))
      setPatterns(pats)
      setTimeOff(off)
      setLoading(false)
    })
  }, [id, today])

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">Loading…</div>
  if (notFound) return <div className="text-center py-16 text-sm text-gray-500">Tech not found. <Link to="/admin/techs" className="text-pink-600">Back</Link></div>

  return (
    <div className="max-w-3xl mx-auto">
      <Link to="/admin/techs" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3">
        <ChevronLeft size={16} /> Nail Techs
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
          {!tech.is_active && <span className="text-xs text-red-500">Inactive</span>}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        <DetailsCard tech={tech} onSaved={setTech} />
        <ServicesCard techId={id} services={services} qualified={qualified} onSaved={setQualified} />
        <ShiftsCard
          techId={id}
          today={today}
          patterns={patterns}
          onSaved={async () => setPatterns(await db.getShiftPatterns(id))}
        />
        <TimeOffCard techId={id} today={today} timeOff={timeOff} setTimeOff={setTimeOff} />
      </div>
    </div>
  )
}

// ── Details ─────────────────────────────────────────────────────────────────
function DetailsCard({ tech, onSaved }) {
  const [form, setForm] = useState({
    name: tech.name,
    commission: String((tech.commission_pct * 100).toFixed(1)),
    is_active: tech.is_active,
    bookable_online: tech.bookable_online ?? true,
    calendar_color: techColor(tech),
    bio: tech.bio ?? '',
  })
  const [state, run] = useFlash()

  function save() {
    return run(async () => {
      if (!form.name.trim()) throw new Error('Name is required')
      const pct = parseFloat(form.commission)
      if (isNaN(pct) || pct < 0 || pct > 100) throw new Error('Commission must be 0–100')
      const patch = {
        name: form.name.trim(),
        commission_pct: pct / 100,
        is_active: form.is_active,
        bookable_online: form.bookable_online,
        calendar_color: form.calendar_color,
        bio: form.bio.trim() || null,
      }
      await db.updateTech(tech.id, patch)
      onSaved({ ...tech, ...patch })
    })
  }

  return (
    <Card icon={User} title="Profile" action={<SaveButton onClick={save} {...state} />}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Name</label>
          <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Commission %</label>
          <input type="number" step="0.1" min="0" max="100" value={form.commission}
            onChange={e => setForm(f => ({ ...f, commission: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">Short bio (shown to customers when booking)</label>
          <input value={form.bio} maxLength={120} placeholder="e.g. Nail art & gel extensions specialist"
            onChange={e => setForm(f => ({ ...f, bio: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-2">Calendar colour</label>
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
          <input type="checkbox" checked={form.is_active} onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} className="rounded" />
          Active
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={form.bookable_online} onChange={e => setForm(f => ({ ...f, bookable_online: e.target.checked }))} className="rounded" />
          Customers can book online with this tech
        </label>
      </div>
      {state.error && <p className="text-sm text-red-600 mt-3">{state.error}</p>}
    </Card>
  )
}

// ── Services ────────────────────────────────────────────────────────────────
function ServicesCard({ techId, services, qualified, onSaved }) {
  const [ids, setIds] = useState(new Set(qualified))
  const [state, run] = useFlash()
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

  function save() {
    return run(async () => {
      // Keep qualifications for inactive services (not shown here)
      const activeIds = new Set(services.map(s => s.id))
      const hidden = [...qualified].filter(sid => !activeIds.has(sid))
      const all = [...new Set([...ids, ...hidden])]
      await db.setTechServices(techId, all)
      onSaved(new Set(all))
    })
  }

  return (
    <Card
      icon={Scissors}
      title="Services"
      desc={`Services this tech can do (${[...ids].filter(i => services.some(s => s.id === i)).length} of ${services.length}). Customers can only book them for these.`}
      action={<SaveButton onClick={save} {...state} />}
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
                  {allOn ? 'Clear' : 'Select all'}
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
        {categories.length === 0 && <p className="text-sm text-gray-400">No active services.</p>}
      </div>
      {state.error && <p className="text-sm text-red-600 mt-3">{state.error}</p>}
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

function ShiftsCard({ techId, today, patterns, onSaved }) {
  const current = patternForDate(patterns, techId, today)
  const upcoming = patterns.filter(p => p.start_date > today)

  const [editing, setEditing] = useState(false)
  const [repeatWeeks, setRepeatWeeks] = useState(current?.repeat_weeks ?? 1)
  const [startDate, setStartDate] = useState(today)
  const [grid, setGrid] = useState(() => patternToGrid(current, 4))
  const [activeWeek, setActiveWeek] = useState(0)
  const [state, run] = useFlash()

  function startEditing() {
    const base = upcoming[upcoming.length - 1] ?? current
    setRepeatWeeks(base?.repeat_weeks ?? 1)
    setGrid(patternToGrid(base, 4))
    setStartDate(today)
    setActiveWeek(0)
    setEditing(true)
  }

  function setDay(week, dayIdx, shifts) {
    setGrid(g => g.map((w, wi) => (wi !== week ? w : w.map((d, di) => (di === dayIdx ? shifts : d)))))
  }

  function copyToAllDays(week, dayIdx) {
    const src = grid[week][dayIdx]
    setGrid(g => g.map((w, wi) => (wi !== week ? w : w.map((d, di) => (di === dayIdx || d.length === 0 ? d : src.map(s => ({ ...s })))))))
  }

  function save() {
    return run(async () => {
      for (let w = 0; w < repeatWeeks; w++) {
        for (let d = 0; d < 7; d++) {
          const err = validateShifts(grid[w][d])
          if (err) throw new Error(`Week ${w + 1}, ${WEEKDAYS[d].long}: ${err}`)
        }
      }
      if (!startDate) throw new Error('Choose a start date')
      const shifts = []
      for (let w = 0; w < repeatWeeks; w++) {
        for (let d = 0; d < 7; d++) {
          for (const s of grid[w][d]) shifts.push({ week: w + 1, day: d + 1, start: s.start, end: s.end })
        }
      }
      await db.saveShiftPattern(techId, { startDate, repeatWeeks, shifts })
      await onSaved()
      setEditing(false)
    })
  }

  async function clearShifts() {
    if (!confirm('Remove all regular shifts from today onwards? Single-day changes are kept.')) return
    await run(async () => {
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
        title="Regular shifts"
        desc="The hours this tech normally works. Change a single day on the Shifts page."
        action={
          <button type="button" onClick={startEditing}
            className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm font-medium hover:bg-gray-50">
            {summaryPattern ? 'Edit' : 'Set shifts'}
          </button>
        }
      >
        {!summaryPattern ? (
          <p className="text-sm text-gray-400">No regular shifts set. This tech can't be booked online until shifts are added.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {summaryPattern.repeat_weeks > 1 && (
              <p className="text-xs text-gray-500">
                Repeats every {summaryPattern.repeat_weeks} weeks, starting the week of {formatDateLabel(summaryPattern.start_date)}.
              </p>
            )}
            {summaryGrid.map((week, wi) => (
              <div key={wi}>
                {weeksToShow > 1 && <p className="text-xs font-semibold text-gray-600 mb-1">Week {wi + 1}</p>}
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
                  {week.map((shifts, di) => (
                    <div key={di} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="w-24 font-medium text-gray-700">{WEEKDAYS[di].long}</span>
                      <span className={`flex-1 ${shifts.length ? 'text-gray-800' : 'text-gray-400'}`}>
                        {shifts.length ? formatShifts(shifts) : 'Not working'}
                      </span>
                      {shifts.length > 0 && <span className="text-xs text-gray-400">{formatHours(shiftMinutes(shifts))}</span>}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-500 mt-1 text-right">
                  Total: {formatHours(week.reduce((sum, d) => sum + shiftMinutes(d), 0))}
                </p>
              </div>
            ))}
          </div>
        )}
        {upcoming.length > 0 && (
          <p className="text-xs text-blue-700 bg-blue-50 rounded-lg px-3 py-2 mt-3">
            New shifts start on {formatDateLabel(upcoming[0].start_date, { weekday: 'long', month: 'long', day: 'numeric' })}.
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
      title="Edit regular shifts"
      action={
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(false)}
            className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">Cancel</button>
          <SaveButton onClick={save} {...state} />
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Schedule type</label>
          <select value={repeatWeeks} onChange={e => { setRepeatWeeks(+e.target.value); setActiveWeek(0) }} className={`${INPUT} w-full`}>
            <option value={1}>Every week</option>
            <option value={2}>Every 2 weeks</option>
            <option value={3}>Every 3 weeks</option>
            <option value={4}>Every 4 weeks</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Starting from</label>
          <input type="date" value={startDate} min={today} onChange={e => setStartDate(e.target.value)} className={`${INPUT} w-full`} />
          {repeatWeeks > 1 && <p className="text-xs text-gray-400 mt-1">Week 1 is the week containing this date.</p>}
        </div>
      </div>

      {repeatWeeks > 1 && (
        <div className="flex gap-1 mb-3">
          {Array.from({ length: repeatWeeks }, (_, i) => (
            <button key={i} type="button" onClick={() => setActiveWeek(i)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${activeWeek === i ? 'bg-pink-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              Week {i + 1}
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
              <span className="text-sm font-medium text-gray-700">{WEEKDAYS[di].long}</span>
            </label>
            <div className="flex-1">
              {shifts.length > 0
                ? <ShiftEditor shifts={shifts} onChange={s => setDay(activeWeek, di, s)} compact />
                : <p className="text-sm text-gray-400 pt-1.5">Not working</p>}
            </div>
            {shifts.length > 0 && (
              <button type="button" onClick={() => copyToAllDays(activeWeek, di)}
                className="flex items-center gap-1 text-xs text-gray-500 hover:text-pink-600 pt-2 shrink-0"
                title="Copy these hours to every other working day this week">
                <Copy size={12} /> Copy to working days
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between mt-3">
        <button type="button" onClick={clearShifts} className="text-xs text-red-600 hover:underline">Remove all regular shifts</button>
        <p className="text-xs text-gray-500">Total: {formatHours(week.reduce((sum, d) => sum + shiftMinutes(d), 0))}</p>
      </div>
      {state.error && <p className="text-sm text-red-600 mt-3">{state.error}</p>}
    </Card>
  )
}

// ── Time off ────────────────────────────────────────────────────────────────
function TimeOffCard({ techId, today, timeOff, setTimeOff }) {
  const [form, setForm] = useState({ startDate: '', endDate: '', reason: '' })
  const [error, setError] = useState('')
  const sorted = useMemo(() => [...timeOff].sort((a, b) => a.start_date.localeCompare(b.start_date)), [timeOff])

  async function add(e) {
    e.preventDefault()
    setError('')
    const endDate = form.endDate || form.startDate
    if (!form.startDate) { setError('Pick a start date'); return }
    if (endDate < form.startDate) { setError('End date is before start date'); return }
    try {
      const row = await db.addTimeOff({ techId, startDate: form.startDate, endDate, reason: form.reason })
      setTimeOff(t => [...t, row])
      setForm({ startDate: '', endDate: '', reason: '' })
    } catch (err) {
      setError(err.message)
    }
  }

  async function remove(rowId) {
    await db.deleteTimeOff(rowId)
    setTimeOff(t => t.filter(r => r.id !== rowId))
  }

  const label = d => formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <Card icon={Plane} title="Time off" desc="Vacation, sick days and other full days off. The tech can't be booked on these days.">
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
          <label className="block text-xs text-gray-500 mb-1">From</label>
          <input type="date" value={form.startDate} min={today} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} className={INPUT} />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">To (optional)</label>
          <input type="date" value={form.endDate} min={form.startDate || today} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} className={INPUT} />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs text-gray-500 mb-1">Reason</label>
          <input value={form.reason} placeholder="e.g. Vacation" onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} className={`${INPUT} w-full`} />
        </div>
        <button type="submit" className="flex items-center gap-1 bg-pink-600 text-white px-3 py-2 rounded-lg text-sm font-medium hover:bg-pink-700">
          <Plus size={15} /> Add
        </button>
      </form>
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </Card>
  )
}
