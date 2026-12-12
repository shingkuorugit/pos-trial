import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { X, Upload, Loader2, AlertTriangle, Check, ChevronDown, ChevronUp, FileSpreadsheet } from 'lucide-react'
import { db } from '../../lib/db.js'
import { fmt } from '../../utils/calculations.js'
import { salonToUtc, mondayOf, formatMinutes, formatDuration, formatTime, formatDateLabel, WEEKDAYS, TECH_COLORS } from '../../utils/schedule.mjs'
import {
  parseAppointmentRows, groupAppointments, serviceVariants, weeklyHours, findOverlaps,
  suggestInterval, suggestStation, normName,
} from '../../utils/appointmentImport.mjs'
import { looksLikeAddonCategory } from '../../utils/serviceOrder.mjs'
import { notifySetupReviewChanged } from '../../hooks/useSetupReview.js'
import { nameCase } from '../../utils/textCase.mjs'

/**
 * Calendar → appointment import (owner only).
 * Upload "Appointment list" exports → preview every change (techs,
 * services, hours, clients, double-bookings) → confirm → save what works and
 * list what failed. Cancelled / no-show rows are skipped; rows already
 * imported (same "Appt. ref.") are skipped too.
 */

const INPUT = 'border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500'
const STEPS = ['techs', 'services', 'hours', 'clients', 'overlaps', 'confirm']
const STEP_LABEL = { techs: 'Techs', services: 'Services', hours: 'Hours', clients: 'Clients', overlaps: 'Double-bookings', confirm: 'Confirm' }
const WALK_IN = 'walk in'

/** normalised name → clients with that name. Built once: normName is slow, and
 *  matching thousands of booking names against thousands of clients by calling
 *  it inside a loop froze the browser. */
function indexClients(clients) {
  const m = new Map()
  for (const c of clients ?? []) {
    const k = normName(c.name)
    const list = m.get(k)
    if (list) list.push(c); else m.set(k, [c])
  }
  return m
}

async function readSheetRows(file) {
  const buf = await file.arrayBuffer()
  const wb = /\.csv$/i.test(file.name)
    ? XLSX.read(new TextDecoder('utf-8').decode(buf), { type: 'string', raw: true }) // TextDecoder drops a UTF-8 BOM itself
    : XLSX.read(buf, { type: 'array' }) // no cellDates: dates stay as wall-clock serial numbers
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
}

function Section({ title, children, right }) {
  return (
    <div className="border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="font-semibold text-gray-800">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  )
}

function Note({ children, tone = 'amber' }) {
  const cls = tone === 'red' ? 'bg-red-50 border-red-200 text-red-800' : tone === 'blue' ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-amber-50 border-amber-200 text-amber-900'
  return <div className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>
}

export default function AppointmentImportModal({ onClose, onDone }) {
  const navigate = useNavigate()
  const [base, setBase] = useState(null) // existing techs, services, clients, refs
  const [loadError, setLoadError] = useState('')
  const [skipClientCheck, setSkipClientCheck] = useState(false)

  const [parsing, setParsing] = useState(false)
  const [parseError, setParseError] = useState('')
  const [data, setData] = useState(null) // { files, rows, skipped, alreadyImported }

  const [step, setStep] = useState(null)
  const [techPlan, setTechPlan] = useState({})     // sourceName → { choice: 'new'|techId|'', name, commission, station, setHours }
  const [svcPlan, setSvcPlan] = useState({})       // serviceKey → { pick: index|'custom', price, duration }
  const [addonCatConfirm, setAddonCatConfirm] = useState({}) // category name → is it an add-on category? (owner-confirmed, ambiguous names only)
  const [clientPlan, setClientPlan] = useState({}) // normName → clientId | 'new' | ''
  const [setInterval_, setSetInterval] = useState(true)
  const [overlapChoice, setOverlapChoice] = useState('') // 'allow' | 'skip'
  const [showSimple, setShowSimple] = useState(false)
  const [showNewClients, setShowNewClients] = useState(false)

  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState(null)
  const [openedAt] = useState(() => Date.now()) // "past" vs "upcoming" in the summary

  // ── Load what already exists ──
  useEffect(() => {
    Promise.all([db.getTechs(), db.getServices(), db.getClients(), db.getImportedRefs()])
      .then(([techs, services, clients, refs]) => setBase({ techs, services, clients, refs }))
      .catch(err => setLoadError(/import_refs/.test(err.message)
        ? 'The database needs updating first: run migration 033_appointment_import.sql in Supabase.'
        : err.message))
  }, [])

  // ── Parse files ──
  async function handleFiles(fileList) {
    const files = [...(fileList ?? [])]
    if (!files.length) return
    setParsing(true); setParseError(''); setData(null)
    try {
      const all = []
      const skipped = { cancelled: 0, noShow: 0, invalid: [] }
      for (const f of files) {
        const res = parseAppointmentRows(await readSheetRows(f), f.name)
        all.push(...res.rows)
        skipped.cancelled += res.skipped.cancelled
        skipped.noShow += res.skipped.noShow
        skipped.invalid.push(...res.skipped.invalid)
      }
      // Same row in two files (overlapping date ranges) → once. Already imported → skip.
      const seen = new Set()
      let alreadyImported = 0
      const rows = all.filter(r => {
        if (seen.has(r.ref)) return false
        seen.add(r.ref)
        if (base.refs.has(r.ref)) { alreadyImported++; return false }
        return true
      })
      const next = { files: files.map(f => f.name), rows, skipped, alreadyImported }
      setData(next)
      if (rows.length) initPlans(rows)
    } catch (err) {
      setParseError(err.message || 'Could not read the file.')
    }
    setParsing(false)
  }

  function initPlans(rows) {
    // Techs
    const tp = {}
    for (const name of [...new Set(rows.map(r => r.tech))]) {
      const candidates = techCandidates(name)
      const sug = suggestStation(rows, name)
      tp[name] = {
        choice: candidates.length ? '' : 'new', // a possible match → owner must decide
        name, commission: '', station: sug.station, setHours: !candidates.length,
      }
    }
    setTechPlan(tp)
    // Services: most used price/length pre-selected
    const sp = {}
    for (const s of serviceVariants(rows)) sp[s.key] = { pick: 0, price: String(s.variants[0].price), duration: String(s.variants[0].duration) }
    setSvcPlan(sp)
    // Category names that merely look add-on-ish ("Nail Art Add-Ons") — ask, don't guess.
    // Pre-checked as add-on; the owner unchecks any that are really their own main category.
    const acc = {}
    for (const cat of new Set(serviceVariants(rows).map(s => s.category))) {
      if (looksLikeAddonCategory(cat)) acc[cat] = true
    }
    setAddonCatConfirm(acc)
    // Clients
    const cp = {}
    const index = indexClients(base.clients)
    for (const name of [...new Set(rows.map(r => r.client))]) {
      const key = normName(name)
      if (key === WALK_IN) continue
      const matches = index.get(key) ?? []
      cp[key] = matches.length === 1 ? matches[0].id : matches.length === 0 ? 'new' : ''
    }
    setClientPlan(cp)
    setOverlapChoice('')
    setStep('techs')
  }

  function techCandidates(name) {
    const key = normName(name)
    const first = key.split(' ')[0]
    return (base?.techs ?? []).filter(t => {
      const k = normName(t.name)
      return k === key || (first && k.split(' ')[0] === first)
    })
  }

  // ── Derived ──
  const rows = useMemo(() => data?.rows ?? [], [data])
  const services = useMemo(() => serviceVariants(rows), [rows])
  const hours = useMemo(() => weeklyHours(rows), [rows])
  const overlaps = useMemo(() => findOverlaps(rows), [rows])
  const appts = useMemo(() => groupAppointments(rows), [rows])
  const interval = useMemo(() => suggestInterval(rows), [rows])
  const sourceTechs = useMemo(() => Object.keys(techPlan), [techPlan])
  const dates = useMemo(() => [...new Set(rows.map(r => r.date))].sort(), [rows])
  const weeks = dates.length ? Math.max(1, Math.round((new Date(dates[dates.length - 1]) - new Date(mondayOf(dates[0]))) / (7 * 86400000)) + 1) : 0
  const steps = STEPS.filter(s => s !== 'overlaps' || overlaps.length)
  const clientNames = useMemo(() => {
    const m = new Map()
    for (const r of rows) { const k = normName(r.client); if (k !== WALK_IN && !m.has(k)) m.set(k, r.client) }
    return m
  }, [rows])
  // Clients step summary — computed once per file, not on every render.
  const clientIndex = useMemo(() => indexClients(base?.clients), [base])
  const clientSummary = useMemo(() => {
    const entries = [...clientNames.entries()]
    return {
      dupes:   entries.filter(([k]) => (clientIndex.get(k)?.length ?? 0) > 1),
      matched: entries.filter(([k]) => clientIndex.get(k)?.length === 1),
      fresh:   entries.filter(([k]) => !clientIndex.has(k)),
      walkIns: appts.filter(a => normName(a.client) === WALK_IN).length,
    }
  }, [clientNames, clientIndex, appts])
  const existingSvc = key => base?.services.find(s => normName(s.name) === key)
  const finalTechName = n => {
    const p = techPlan[n]
    if (!p) return n
    if (p.choice === 'new') return p.name.trim() || n
    return base?.techs.find(t => t.id === p.choice)?.name ?? n
  }

  // ── Validation per step ──
  function stepProblem(s) {
    if (s === 'techs') {
      for (const n of sourceTechs) {
        const p = techPlan[n]
        if (!p.choice) return `Choose whether "${n}" is an existing tech or a new one.`
        if (p.choice === 'new') {
          if (!p.name.trim()) return `Enter a name for "${n}".`
          const c = parseFloat(p.commission)
          if (p.commission === '' || isNaN(c) || c < 0 || c > 100) return `Enter a commission % (0–100) for ${p.name || n}.`
        }
      }
      const newNames = sourceTechs.filter(n => techPlan[n].choice === 'new').map(n => normName(techPlan[n].name))
      if (new Set(newNames).size !== newNames.length) return 'Two new techs have the same name.'
      const linked = sourceTechs.map(n => techPlan[n].choice).filter(c => c && c !== 'new')
      if (new Set(linked).size !== linked.length) return 'Two CRM team members are linked to the same tech.'
    }
    if (s === 'services') {
      for (const sv of services) {
        const p = svcPlan[sv.key]
        if (p?.pick === 'custom') {
          const price = parseFloat(p.price), dur = parseInt(p.duration, 10)
          if (isNaN(price) || price < 0) return `Enter a price for ${sv.name}.`
          if (isNaN(dur) || dur < 5 || dur > 600) return `Length for ${sv.name} must be 5–600 minutes.`
        }
      }
    }
    if (s === 'clients') {
      for (const [k, v] of Object.entries(clientPlan)) if (!v) return `Pick which client "${clientNames.get(k)}" is.`
    }
    if (s === 'overlaps' && overlaps.length && !overlapChoice) return 'Choose what to do with the double-bookings.'
    return null
  }
  const problem = step && step !== 'confirm' ? stepProblem(step) : null

  // ── Save ──
  async function runImport() {
    setSaving(true)
    const failed = []
    const counts = { techs: 0, services: 0, clients: 0, appts: 0, completed: 0, booked: 0, skippedOverlap: 0 }
    const review = { techs: [], services: [], shifts: [], booking: [] }
    try {
      // 1. Techs
      setProgress('Adding techs…')
      const techId = {}
      const newTechIds = []
      const startOrder = base.techs.reduce((m, t) => Math.max(m, t.sort_order ?? 0), 0)
      for (const [i, n] of sourceTechs.entries()) {
        const p = techPlan[n]
        if (p.choice === 'new') {
          try {
            const tech = await db.importInsert('nail_techs', {
              name: p.name.trim(), commission_pct: parseFloat(p.commission) / 100, is_active: true, bookable_online: true,
              calendar_color: TECH_COLORS[(base.techs.length + i) % TECH_COLORS.length], sort_order: startOrder + i + 1,
              station: p.station.trim() || null,
            })
            techId[n] = tech.id; newTechIds.push(tech.id); counts.techs++
          } catch (err) { failed.push(`Tech ${p.name}: ${err.message}`) }
        } else {
          techId[n] = p.choice
          const existing = base.techs.find(t => t.id === p.choice)
          if (p.station.trim() && !existing?.station) await db.updateTech(p.choice, { station: p.station.trim() })
        }
      }
      if (counts.techs) {
        review.techs.push(`Added ${counts.techs} tech${counts.techs > 1 ? 's' : ''}: ${sourceTechs.filter(n => techPlan[n].choice === 'new').map(n => techPlan[n].name.trim()).join(', ')}. Check names, commission %, stations, colours and bios.`)
        review.techs.push('Every new tech can do every service. Open each tech and remove the services they don\'t do.')
        review.techs.push('New techs have no app login yet. Add one on the Staff page if they need it.')
      }

      // 2. Services
      setProgress('Adding services…')
      const serviceId = {}
      const serviceName = {}
      const newServiceIds = []
      const chosenNotMostCommon = []
      for (const sv of services) {
        const p = svcPlan[sv.key]
        const v = p.pick === 'custom' ? { price: parseFloat(p.price), duration: parseInt(p.duration, 10) } : sv.variants[p.pick]
        const duration = Math.min(600, Math.max(5, v.duration))
        const ex = existingSvc(sv.key)
        try {
          if (ex) {
            const err = await db.updateServiceStrict(ex.id, { price: v.price, duration_min: duration, category: sv.category, is_active: true })
            if (err) throw new Error(err)
            serviceId[sv.key] = ex.id; serviceName[sv.key] = ex.name
          } else {
            const row = await db.importInsert('service_catalog', {
              name: sv.name, category: sv.category, price: v.price, duration_min: duration, is_active: true, bookable_online: true,
            })
            serviceId[sv.key] = row.id; serviceName[sv.key] = row.name; newServiceIds.push(row.id)
          }
          counts.services++
          if (sv.variants.length > 1) chosenNotMostCommon.push(`${sv.name} (${fmt(v.price)}, ${formatDuration(duration)})`)
        } catch (err) { failed.push(`Service ${sv.name}: ${err.message}`) }
      }
      if (counts.services) {
        review.services.push(`Added or updated ${counts.services} services with CRM's names, categories, prices and lengths.`)
        if (chosenNotMostCommon.length) review.services.push(`These had several prices/lengths in CRM. Check the one you chose: ${chosenNotMostCommon.join('; ')}.`)
        review.services.push('Check which services should be bookable online and add descriptions or quick prices if you use them.')
      }

      // 2b. Category attributes: create a row per category, with add-on status
      // the owner confirmed for ambiguous names ("Nail Art Add-Ons" etc.).
      setProgress('Setting up categories…')
      try {
        const allCatNames = [...new Set(services.map(sv => sv.category))]
        await db.setCategoryAddonFlags(allCatNames, addonCatConfirm)
        const addonCats = Object.entries(addonCatConfirm).filter(([, v]) => v).map(([k]) => k)
        if (addonCats.length) {
          review.services.push(`Marked as add-on categories: ${addonCats.join(', ')} — hidden from the main booking menu. Attach them under a main category's "Offers these add-on categories" in Admin → Services so they show there.`)
        }
      } catch (err) { failed.push(`Setting up categories: ${err.message}`) }

      // 3. Who can do what: new techs → every service; every tech → new services
      setProgress('Linking techs to services…')
      try {
        const allTechIds = [...new Set([...base.techs.filter(t => t.is_active).map(t => t.id), ...newTechIds])]
        const allServiceIds = [...new Set([...base.services.filter(s => s.is_active).map(s => s.id), ...Object.values(serviceId)])]
        const pairs = []
        for (const t of newTechIds) for (const s of allServiceIds) pairs.push({ tech_id: t, service_id: s })
        for (const t of allTechIds) for (const s of newServiceIds) pairs.push({ tech_id: t, service_id: s })
        await db.addTechServicePairs(pairs)
      } catch (err) { failed.push(`Linking techs to services: ${err.message}`) }

      // 4. Regular hours
      setProgress('Setting tech hours…')
      const hoursSet = []
      for (const n of sourceTechs) {
        if (!techPlan[n].setHours || !techId[n]) continue
        const shifts = Object.entries(hours[n] ?? {}).map(([day, h]) => ({ week: 1, day: Number(day), start: h.start, end: h.end }))
        try {
          await db.saveShiftPattern(techId[n], { startDate: mondayOf(dates[0]), repeatWeeks: 1, shifts })
          hoursSet.push(finalTechName(n))
        } catch (err) { failed.push(`Hours for ${finalTechName(n)}: ${err.message}`) }
      }
      if (hoursSet.length) {
        review.shifts.push(`Regular hours for ${hoursSet.join(', ')} were worked out from ${weeks} week${weeks > 1 ? 's' : ''} of CRM bookings: earliest start to latest finish on each weekday.`)
        review.shifts.push('Weekdays with no bookings were set as days off, and real shifts may start earlier or end later. Check every tech\'s regular hours and lunch breaks.')
      }

      // 5. Booking interval
      if (setInterval_) {
        try {
          await db.updateSettings({ booking_slot_interval_min: interval })
          review.booking.push(`Online booking start times set to every ${interval} min to match the CRM bookings. Check this and the other booking rules (notice, cancel cutoff, approval).`)
        } catch (err) { failed.push(`Booking interval: ${err.message}`) }
      }

      // 6. Clients
      setProgress('Adding clients…')
      const clientById = new Map(base.clients.map(c => [c.id, c]))
      const clientFor = {} // normName → client row
      for (const [k, v] of Object.entries(clientPlan)) {
        if (v !== 'new') { clientFor[k] = clientById.get(v); continue }
        try {
          const c = await db.importInsert('clients', {
            name: clientNames.get(k), notes: 'Added by the CRM appointment import (no phone/email in that file)',
            visit_count: 0, visit_dates: [], client_id_number: await db.getNextClientId(),
          })
          clientFor[k] = c; clientById.set(c.id, c); counts.clients++
        } catch (err) { failed.push(`Client ${clientNames.get(k)}: ${err.message}`) }
      }
      if (rows.some(r => normName(r.client) === WALK_IN)) {
        let walkIn = base.clients.find(c => normName(c.name) === WALK_IN)
        if (!walkIn) {
          try {
            walkIn = await db.importInsert('clients', {
              name: 'Walk-In', notes: 'Shared client for walk-ins who leave no phone or email',
              visit_count: 0, visit_dates: [], client_id_number: await db.getNextClientId(),
            })
            counts.clients++
          } catch (err) { failed.push(`Walk-In client: ${err.message}`) }
        }
        if (walkIn) clientFor[WALK_IN] = walkIn
      }

      // 7. Appointments
      const overlapRefs = new Set(overlaps.flatMap(o => [o.a.ref, o.b.ref]))
      const skipRefs = new Set(overlapChoice === 'skip' ? overlaps.map(o => o.b.ref) : [])
      const nowMs = Date.now()
      const visits = new Map() // clientId → Set(dates) of completed visits
      const todo = appts.filter(a => {
        if (a.items.some(it => skipRefs.has(it.ref))) { counts.skippedOverlap++; return false }
        return true
      })
      let doneCount = 0
      const saveOne = async a => {
        const key = normName(a.client)
        const client = clientFor[key]
        const missing = a.items.find(it => !techId[it.tech] || !serviceId[normName(it.service)])
        if (missing) { failed.push(`${a.client} ${formatDateLabel(a.date)}: tech or service wasn't added`); return }
        const items = a.items.map(it => ({
          guest_index: it.guestIndex, guest_name: it.guestName,
          service_id: serviceId[normName(it.service)], service_name: serviceName[normName(it.service)],
          tech_id: techId[it.tech], tech_requested: false,
          start_at: salonToUtc(a.date, it.start).toISOString(), end_at: salonToUtc(a.date, it.end).toISOString(),
          price: it.price,
        }))
        const endMs = Math.max(...items.map(it => new Date(it.end_at).getTime()))
        const status = endMs < nowMs ? 'completed' : 'booked'
        const tables = [...new Set(a.items.filter(it => it.resource).map(it => `${it.resource} (${finalTechName(it.tech)})`))]
        const appt = {
          client_id: client?.id ?? null,
          customer_name: client?.name ?? a.client,
          customer_phone: client?.phone ?? '',
          customer_email: client?.email || null,
          status,
          source: key === WALK_IN ? 'walk_in' : a.online ? 'online' : 'staff',
          total_price: items.reduce((s, it) => s + (Number(it.price) || 0), 0),
          internal_notes: [`Imported from CRM (ref ${a.refs.join(', ')})`, tables.length ? `Table: ${tables.join(', ')}` : null].filter(Boolean).join(' · '),
          import_refs: a.refs,
        }
        try {
          await db.createAppointment(appt, items, { allowOverlap: overlapChoice === 'allow' && a.items.some(it => overlapRefs.has(it.ref)) })
          counts.appts++
          counts[status === 'completed' ? 'completed' : 'booked']++
          if (status === 'completed' && client && key !== WALK_IN) {
            if (!visits.has(client.id)) visits.set(client.id, new Set())
            visits.get(client.id).add(a.date)
          }
        } catch (err) {
          failed.push(`${a.client} ${formatDateLabel(a.date)} ${formatMinutes(a.items[0].start)}: ${err.code === 'OVERLAP' ? 'the tech is already booked at that time' : err.message}`)
        }
        doneCount++
        setProgress(`Adding appointments… ${doneCount} / ${todo.length}`)
      }
      const queue = [...todo]
      await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await saveOne(queue.shift()) }))

      // 8. Visit counts: only visits after the client's last visit already on file
      setProgress('Updating client visits…')
      for (const [id, set] of visits) {
        const c = clientById.get(id)
        const newer = [...set].filter(d => !c.last_visit_date || d > c.last_visit_date).sort()
        if (!newer.length) continue
        try { await db.updateClient(id, { visit_count: (c.visit_count || 0) + newer.length, last_visit_date: newer[newer.length - 1] }) }
        catch (err) { failed.push(`Visits for ${c.name}: ${err.message}`) }
      }

      // 9. ⚠ notes
      for (const [area, items] of Object.entries(review)) {
        try { await db.addSetupReview(area, items) } catch (err) { failed.push(`Review note (${area}): ${err.message}`) }
      }
      notifySetupReviewChanged()
    } catch (err) {
      failed.push(err.message)
    }
    setSaving(false)
    setProgress('')
    setResult({ counts, failed })
  }

  // ── Render ──
  const stepIdx = steps.indexOf(step)

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start sm:items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[95vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h2 className="font-bold text-gray-900 flex items-center gap-2"><FileSpreadsheet size={18} className="text-pink-600" /> Import appointments from CRM</h2>
          {!saving && <button onClick={onClose} className="p-1 rounded-lg hover:bg-gray-100"><X size={18} /></button>}
        </div>

        {step && !result && !saving && (
          <div className="flex gap-1 px-5 pt-3 overflow-x-auto">
            {steps.map((s, i) => (
              <div key={s} className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${i === stepIdx ? 'bg-pink-600 text-white' : i < stepIdx ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-500'}`}>
                {i + 1}. {STEP_LABEL[s]}
              </div>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
          {loadError && <Note tone="red">{loadError}</Note>}
          {!base && !loadError && <div className="py-10 text-center text-gray-400"><Loader2 className="animate-spin inline" /></div>}

          {/* ── Pick files ── */}
          {base && !step && !result && (
            <>
              {base.clients.length === 0 && !skipClientCheck && (
                <Note>
                  <p className="font-semibold">Import your CRM client list first</p>
                  <p className="mt-1">The appointment export only has client names. Importing the client list first (Clients → Import → CRM client list) links each booking to the client's phone and email.</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={() => navigate('/clients')} className="rounded-lg bg-amber-500 text-white px-3 py-1.5 text-sm font-medium hover:bg-amber-600">Go to Clients</button>
                    <button onClick={() => setSkipClientCheck(true)} className="rounded-lg border border-amber-300 px-3 py-1.5 text-sm hover:bg-amber-100">Continue without clients</button>
                  </div>
                </Note>
              )}
              {(base.clients.length > 0 || skipClientCheck) && (
                <>
                  {base.clients.length > 0 && (
                    <Note>
                      <p className="font-semibold">Reminder: import the CRM client list first</p>
                      <p className="mt-1">You have <b>{base.clients.length}</b> client{base.clients.length !== 1 ? 's' : ''} on file. If you haven't imported your latest CRM client list yet (Clients → Import → CRM client list), do that first so bookings get each client's phone and email.</p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button onClick={() => navigate('/clients')} className="rounded-lg border border-amber-300 px-3 py-1.5 text-sm hover:bg-amber-100">Go to Clients</button>
                      </div>
                    </Note>
                  )}
                  <div className="text-sm text-gray-600 space-y-1">
                    <p>In CRM, open <b>Reports → Appointment list</b>, choose a date range (a month or more works best) and export it as Excel or CSV. You can select several files.</p>
                    <p>Nothing is saved until you've checked everything and pressed <b>Import</b> at the end.</p>
                  </div>
                  <label className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-xl py-10 cursor-pointer ${parsing ? 'opacity-50' : 'hover:border-pink-400 hover:bg-pink-50'} border-gray-300`}>
                    {parsing ? <Loader2 className="animate-spin text-pink-600" /> : <Upload className="text-pink-600" />}
                    <span className="text-sm font-medium text-gray-700">{parsing ? 'Reading…' : 'Choose CRM export file(s)'}</span>
                    <span className="text-xs text-gray-400">.xlsx or .csv</span>
                    <input type="file" multiple accept=".xlsx,.xls,.csv" className="hidden" disabled={parsing}
                      onChange={e => { handleFiles(e.target.files); e.target.value = '' }} />
                  </label>
                  {parseError && <Note tone="red">{parseError}</Note>}
                  {data && !data.rows.length && (
                    <Note tone="blue">
                      Nothing new to import.
                      {data.alreadyImported > 0 && ` ${data.alreadyImported} booked service${data.alreadyImported > 1 ? 's were' : ' was'} already imported earlier.`}
                      {(data.skipped.cancelled + data.skipped.noShow) > 0 && ` ${data.skipped.cancelled + data.skipped.noShow} cancelled / no-show skipped.`}
                    </Note>
                  )}
                </>
              )}
            </>
          )}

          {/* ── File summary (all steps) ── */}
          {data && step && !result && !saving && (
            <p className="text-xs text-gray-500">
              {data.files.join(', ')}: {rows.length} services in {appts.length} appointments, {dates[0] && formatDateLabel(dates[0])} – {dates.length && formatDateLabel(dates[dates.length - 1])}.
              {' '}Skipped: {data.skipped.cancelled} cancelled, {data.skipped.noShow} no-show{data.alreadyImported ? `, ${data.alreadyImported} already imported` : ''}{data.skipped.invalid.length ? `, ${data.skipped.invalid.length} unreadable` : ''}.
            </p>
          )}
          {step === 'techs' && data.skipped.invalid.length > 0 && (
            <Note tone="red"><p className="font-semibold">Rows that couldn't be read (they will be skipped)</p><ul className="list-disc pl-5 mt-1">{data.skipped.invalid.map((x, i) => <li key={i}>{x}</li>)}</ul></Note>
          )}

          {/* ── Techs ── */}
          {step === 'techs' && !saving && !result && (
            <>
              <p className="text-sm text-gray-600">These team members are in the file. Emoji were removed from the names; you can change any name. Every tech needs a commission %.</p>
              {sourceTechs.map(n => {
                const p = techPlan[n]
                const cands = techCandidates(n)
                const set = patch => setTechPlan(tp => ({ ...tp, [n]: { ...tp[n], ...patch } }))
                const count = rows.filter(r => r.tech === n).length
                const raw = rows.find(r => r.tech === n)?.techRaw
                return (
                  <Section key={n} title={<span>{raw} <span className="text-xs font-normal text-gray-400">· {count} services</span></span>}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-gray-600 mb-1">Who is this?</label>
                        <select value={p.choice} onChange={e => set({ choice: e.target.value, setHours: e.target.value === 'new' })} className={`${INPUT} w-full ${!p.choice ? 'border-amber-400 bg-amber-50' : ''}`}>
                          {!p.choice && <option value="">Choose…</option>}
                          {cands.length > 0 && <optgroup label="Possible match">{cands.map(t => <option key={t.id} value={t.id}>Same person as existing tech: {t.name}</option>)}</optgroup>}
                          <option value="new">Create a new tech</option>
                          {(base.techs.filter(t => !cands.includes(t))).length > 0 && (
                            <optgroup label="Other existing techs">{base.techs.filter(t => !cands.includes(t)).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
                          )}
                        </select>
                        {cands.length > 0 && !p.choice && <p className="text-xs text-amber-700 mt-1">A tech with a similar name already exists. Is it the same person?</p>}
                      </div>
                      {p.choice === 'new' && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">Name</label>
                            <input value={p.name} onChange={e => set({ name: nameCase(e.target.value) })} className={`${INPUT} w-full`} />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-600 mb-1">Commission %</label>
                            <input type="number" min="0" max="100" step="0.5" value={p.commission} placeholder="e.g. 45"
                              onChange={e => set({ commission: e.target.value })} className={`${INPUT} w-full ${p.commission === '' ? 'border-amber-400 bg-amber-50' : ''}`} />
                          </div>
                        </>
                      )}
                      {p.choice && (
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-gray-600 mb-1">Station (table / chair)</label>
                          <input value={p.station} onChange={e => set({ station: e.target.value })} placeholder="e.g. Nail Table 2" className={`${INPUT} w-full`} />
                          <p className="text-xs text-gray-400 mt-1">Suggested from the CRM resources this tech used.</p>
                        </div>
                      )}
                    </div>
                  </Section>
                )
              })}
            </>
          )}

          {/* ── Services ── */}
          {step === 'services' && !saving && !result && (
            <>
              <p className="text-sm text-gray-600">Your system keeps <b>one price and one length per service</b>. When CRM had several, choose which to use. Each imported appointment still keeps its exact CRM price and time.</p>
              {Object.keys(addonCatConfirm).length > 0 && (
                <Section title="Possible add-on categories — please confirm">
                  <p className="text-sm text-gray-600 mb-2">
                    These category names look like they might be <b>add-ons</b> (shown only attached to a main service on the booking page, not in the main menu). Uncheck any that are really their own main category.
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {Object.keys(addonCatConfirm).sort().map(cat => (
                      <label key={cat} className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={addonCatConfirm[cat]} className="accent-pink-600"
                          onChange={e => setAddonCatConfirm(ac => ({ ...ac, [cat]: e.target.checked }))} />
                        <span className="font-medium">{cat}</span>
                        <span className="text-xs text-gray-400">is an add-on category</span>
                      </label>
                    ))}
                  </div>
                </Section>
              )}
              {services.filter(s => s.variants.length > 1).map(sv => {
                const p = svcPlan[sv.key]
                const set = patch => setSvcPlan(sp => ({ ...sp, [sv.key]: { ...sp[sv.key], ...patch } }))
                return (
                  <Section key={sv.key} title={<span>{sv.name} <span className="text-xs font-normal text-gray-400">· {sv.category}</span></span>}
                    right={<span className="text-xs bg-amber-100 text-amber-800 rounded-full px-2 py-0.5">{sv.variants.length} versions</span>}>
                    {existingSvc(sv.key) && <p className="text-xs text-blue-700 mb-2">Updates your existing service "{existingSvc(sv.key).name}".</p>}
                    <div className="flex flex-col gap-1">
                      {sv.variants.map((v, i) => (
                        <label key={i} className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="radio" checked={p.pick === i} onChange={() => set({ pick: i })} className="accent-pink-600" />
                          <span className="font-medium">{fmt(v.price)}</span> · {formatDuration(v.duration)}
                          <span className="text-xs text-gray-400">used {v.count}×{i === 0 ? ' (most common)' : ''}</span>
                        </label>
                      ))}
                      <label className="flex flex-wrap items-center gap-2 text-sm cursor-pointer">
                        <input type="radio" checked={p.pick === 'custom'} onChange={() => set({ pick: 'custom' })} className="accent-pink-600" />
                        Other:
                        <span className="flex items-center gap-1">$<input type="number" min="0" step="0.01" value={p.price} onFocus={() => set({ pick: 'custom' })} onChange={e => set({ price: e.target.value, pick: 'custom' })} className={`${INPUT} w-20`} /></span>
                        <span className="flex items-center gap-1"><input type="number" min="5" max="600" step="5" value={p.duration} onFocus={() => set({ pick: 'custom' })} onChange={e => set({ duration: e.target.value, pick: 'custom' })} className={`${INPUT} w-20`} /> min</span>
                      </label>
                    </div>
                  </Section>
                )
              })}
              {services.some(s => s.variants.length === 1) && (
                <Section title={`${services.filter(s => s.variants.length === 1).length} services with one price and length`}
                  right={<button onClick={() => setShowSimple(o => !o)} className="text-xs text-pink-600 flex items-center gap-1">{showSimple ? <>Hide <ChevronUp size={14} /></> : <>Show <ChevronDown size={14} /></>}</button>}>
                  <p className="text-sm text-gray-500">These are added exactly as in CRM.</p>
                  {showSimple && (
                    <ul className="mt-2 text-sm divide-y divide-gray-100">
                      {services.filter(s => s.variants.length === 1).map(sv => (
                        <li key={sv.key} className="py-1 flex justify-between gap-2">
                          <span>{sv.name} <span className="text-xs text-gray-400">· {sv.category}{existingSvc(sv.key) ? ' · updates existing' : ''}</span></span>
                          <span className="text-gray-600 whitespace-nowrap">{fmt(sv.variants[0].price)} · {formatDuration(sv.variants[0].duration)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              )}
            </>
          )}

          {/* ── Hours ── */}
          {step === 'hours' && !saving && !result && (
            <>
              <Note>Regular weekly hours are worked out from {weeks} week{weeks > 1 ? 's' : ''} of bookings: each tech's <b>earliest start to latest finish</b> on each weekday. Weekdays with no bookings become <b>days off</b>. You'll get a ⚠ reminder to check them in Shifts afterwards.</Note>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500">
                      <th className="text-left py-1 pr-2">Tech</th>
                      {WEEKDAYS.map(d => <th key={d.day} className="px-1 py-1 text-center">{d.short}</th>)}
                      <th className="px-1 py-1 text-center">Set hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {sourceTechs.map(n => (
                      <tr key={n} className={techPlan[n].setHours ? '' : 'opacity-50'}>
                        <td className="py-2 pr-2 font-medium whitespace-nowrap">{finalTechName(n)}</td>
                        {WEEKDAYS.map(d => {
                          const h = hours[n]?.[d.day]
                          return <td key={d.day} className="px-1 py-2 text-center text-xs whitespace-nowrap">{h ? <>{formatTime(h.start)}<br />{formatTime(h.end)}</> : <span className="text-gray-300">Off</span>}</td>
                        })}
                        <td className="px-1 py-2 text-center">
                          <input type="checkbox" checked={techPlan[n].setHours} className="accent-pink-600"
                            onChange={e => setTechPlan(tp => ({ ...tp, [n]: { ...tp[n], setHours: e.target.checked } }))} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-500">Hours start the week of {formatDateLabel(mondayOf(dates[0]))} and repeat every week. Existing techs you linked are unticked by default so their current hours stay.</p>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={setInterval_} onChange={e => setSetInterval(e.target.checked)} className="accent-pink-600 mt-0.5" />
                <span>Set online booking start times to <b>every {interval} min</b> (what the CRM bookings use).</span>
              </label>
            </>
          )}

          {/* ── Clients ── */}
          {step === 'clients' && !saving && !result && (() => {
            const { dupes, matched, fresh, walkIns } = clientSummary
            return (
              <>
                <p className="text-sm text-gray-600">Bookings are matched to your clients by name (the CRM appointment export has no phone or email).</p>
                {fresh.length > 0 && (
                  <Note>
                    <p className="font-semibold">{fresh.length} client{fresh.length !== 1 ? 's are' : ' is'} not in your client list</p>
                    <p className="mt-1">These bookings would be added with a <b>name only</b> (no phone or email). If you haven't imported your CRM client list yet, stop here: go to Clients → Import → CRM client list, then come back and upload this file again. Nothing has been saved yet.</p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <button onClick={() => navigate('/clients')} className="rounded-lg bg-amber-500 text-white px-3 py-1.5 text-sm font-medium hover:bg-amber-600">Stop and go to Clients</button>
                      <span className="text-xs text-amber-800 self-center">or press Next to add them with name only</span>
                    </div>
                  </Note>
                )}
                {dupes.length > 0 && (
                  <Section title={`${dupes.length} name${dupes.length > 1 ? 's' : ''} match more than one client: pick the right one`}>
                    <div className="flex flex-col gap-3">
                      {dupes.map(([k, name]) => (
                        <div key={k}>
                          <label className="block text-sm font-medium text-gray-700 mb-1">{name}</label>
                          <select value={clientPlan[k]} onChange={e => setClientPlan(cp => ({ ...cp, [k]: e.target.value }))}
                            className={`${INPUT} w-full ${!clientPlan[k] ? 'border-amber-400 bg-amber-50' : ''}`}>
                            {!clientPlan[k] && <option value="">Choose…</option>}
                            {(clientIndex.get(k) ?? []).map(c => (
                              <option key={c.id} value={c.id}>{c.name} · {c.phone || 'no phone'} · {c.email || 'no email'}</option>
                            ))}
                            <option value="new">A different person: create a new client</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </Section>
                )}
                <Section title="Summary">
                  <ul className="text-sm space-y-1">
                    <li>✓ <b>{matched.length}</b> matched to an existing client</li>
                    <li>+ <b>{fresh.length}</b> new client{fresh.length !== 1 ? 's' : ''}, with name only{fresh.length > 0 && (
                      <button onClick={() => setShowNewClients(o => !o)} className="ml-2 text-xs text-pink-600">{showNewClients ? 'hide' : 'show'}</button>)}</li>
                    {walkIns > 0 && <li>• <b>{walkIns}</b> walk-in booking{walkIns > 1 ? 's' : ''} go to one shared "Walk-In" client</li>}
                  </ul>
                  {showNewClients && <p className="text-xs text-gray-500 mt-2">{fresh.map(([, n]) => n).join(', ')}</p>}
                  {fresh.length > 0 && base.clients.length > 0 && <p className="text-xs text-amber-700 mt-2">New clients have no phone or email. If some are in your client list under a different spelling, merge them later in Clients → possible duplicates.</p>}
                </Section>
              </>
            )
          })()}

          {/* ── Double-bookings ── */}
          {step === 'overlaps' && !saving && !result && (
            <>
              <Note tone="red">
                <p className="font-semibold">The file has {overlaps.length} double-booking{overlaps.length > 1 ? 's' : ''}: the same tech booked twice at the same time.</p>
                <ul className="list-disc pl-5 mt-2 space-y-1">
                  {overlaps.map((o, i) => (
                    <li key={i}>{finalTechName(o.tech)}, {formatDateLabel(o.date)}: {o.a.client} {formatMinutes(o.a.start)}–{formatMinutes(o.a.end)} ({o.a.service}) overlaps {o.b.client} {formatMinutes(o.b.start)}–{formatMinutes(o.b.end)} ({o.b.service})</li>
                  ))}
                </ul>
              </Note>
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" checked={overlapChoice === 'allow'} onChange={() => setOverlapChoice('allow')} className="accent-pink-600 mt-0.5" />
                  <span><b>Import them anyway</b>, double-booked like in CRM. You can move them on the calendar later.</span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" checked={overlapChoice === 'skip'} onChange={() => setOverlapChoice('skip')} className="accent-pink-600 mt-0.5" />
                  <span><b>Skip the later booking</b> of each pair (the whole appointment it belongs to).</span>
                </label>
              </div>
            </>
          )}

          {/* ── Confirm ── */}
          {step === 'confirm' && !saving && !result && (() => {
            const past = appts.filter(a => salonToUtc(a.date, Math.max(...a.items.map(i => i.end))).getTime() < openedAt).length
            const newTechs = sourceTechs.filter(n => techPlan[n].choice === 'new').length
            const newSvcs = services.filter(s => !existingSvc(s.key)).length
            const newClients = Object.values(clientPlan).filter(v => v === 'new').length
            return (
              <>
                <Section title="Ready to import">
                  <ul className="text-sm space-y-1.5">
                    <li><b>{newTechs}</b> new tech{newTechs !== 1 ? 's' : ''}{sourceTechs.length - newTechs > 0 ? `, ${sourceTechs.length - newTechs} linked to existing` : ''}</li>
                    <li><b>{newSvcs}</b> new service{newSvcs !== 1 ? 's' : ''}{services.length - newSvcs > 0 ? `, ${services.length - newSvcs} existing updated` : ''}</li>
                    {Object.values(addonCatConfirm).some(Boolean) && (
                      <li>Add-on categories: <b>{Object.entries(addonCatConfirm).filter(([, v]) => v).map(([k]) => k).join(', ')}</b></li>
                    )}
                    <li>Regular hours for <b>{sourceTechs.filter(n => techPlan[n].setHours).length}</b> tech(s){setInterval_ ? `, booking times every ${interval} min` : ''}</li>
                    <li><b>{newClients}</b> new client{newClients !== 1 ? 's' : ''}</li>
                    <li><b>{appts.length}</b> appointments: <b>{past}</b> past (saved as <i>completed</i>, no slip, so not in daily close or payroll) and <b>{appts.length - past}</b> upcoming (<i>booked</i>)</li>
                    {overlaps.length > 0 && <li>Double-bookings: {overlapChoice === 'allow' ? 'imported anyway' : 'later booking skipped'}</li>}
                  </ul>
                </Section>
                <Note tone="blue">Clients are <b>not</b> emailed or notified. Imported bookings get new booking IDs; their CRM refs and tables are saved in the staff notes.</Note>
              </>
            )
          })()}

          {/* ── Saving / result ── */}
          {saving && (
            <div className="py-10 flex flex-col items-center gap-3 text-gray-600">
              <Loader2 className="animate-spin text-pink-600" size={28} />
              <p className="text-sm">{progress || 'Working…'}</p>
              <p className="text-xs text-gray-400">Keep this window open.</p>
            </div>
          )}
          {result && (
            <>
              <Note tone={result.failed.length ? 'amber' : 'blue'}>
                <p className="font-semibold flex items-center gap-1.5"><Check size={16} /> Import finished</p>
                <ul className="mt-1 space-y-0.5">
                  <li>{result.counts.appts} appointments added ({result.counts.completed} completed, {result.counts.booked} upcoming)</li>
                  <li>{result.counts.techs} techs, {result.counts.services} services, {result.counts.clients} clients added or updated</li>
                  {result.counts.skippedOverlap > 0 && <li>{result.counts.skippedOverlap} double-booked appointment(s) skipped</li>}
                </ul>
              </Note>
              {result.failed.length > 0 && (
                <Note tone="red">
                  <p className="font-semibold flex items-center gap-1.5"><AlertTriangle size={16} /> {result.failed.length} thing{result.failed.length > 1 ? 's' : ''} couldn't be saved</p>
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">{result.failed.map((x, i) => <li key={i}>{x}</li>)}</ul>
                  <p className="mt-2 text-xs">Uploading the same file again only adds what's missing.</p>
                </Note>
              )}
              <p className="text-sm text-gray-600">Look for the yellow <AlertTriangle size={14} className="inline text-amber-500" /> on <b>Admin</b>: Techs, Services, Shifts and Appointment settings each list what to check.</p>
            </>
          )}
        </div>

        {/* ── Footer ── */}
        {!saving && (step || result) && (
          <div className="border-t border-gray-200 px-5 py-3 flex items-center gap-3">
            {result ? (
              <button onClick={() => onDone(dates[0])} className="ml-auto rounded-lg bg-pink-600 text-white px-4 py-2 text-sm font-medium hover:bg-pink-700">Close and view calendar</button>
            ) : (
              <>
                <button onClick={() => (stepIdx > 0 ? setStep(steps[stepIdx - 1]) : (setStep(null), setData(null)))}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">Back</button>
                {problem && <p className="text-xs text-amber-700 flex-1 text-right">{problem}</p>}
                {step === 'confirm' ? (
                  <button onClick={runImport} className="ml-auto rounded-lg bg-pink-600 text-white px-4 py-2 text-sm font-medium hover:bg-pink-700">Import</button>
                ) : (
                  <button onClick={() => setStep(steps[stepIdx + 1])} disabled={!!problem}
                    className="ml-auto rounded-lg bg-pink-600 text-white px-4 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-40">Next</button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
