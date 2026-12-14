import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, X, UserPlus, Scale, Check } from 'lucide-react'
import { db } from '../../lib/db.js'
import { fmt } from '../../utils/calculations.js'
import PhoneField from '../PhoneField.jsx'
import { displayPhone } from '../../utils/phone.mjs'
import { formatMinutes, formatDuration, salonToUtc, utcToSalon } from '../../utils/schedule.mjs'
import { suggestTech } from '../../utils/availability.mjs'
import { buildFairDay, quickPricesOf } from '../../utils/fairDay.js'
import SearchableSelect from '../SearchableSelect.jsx'
import { emailCase, nameCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const SMALL = 'border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

const TIME_OPTIONS = Array.from({ length: ((23 - 6) * 60) / 5 + 1 }, (_, i) => 6 * 60 + i * 5) // 6:00am–11:00pm
const DURATIONS = Array.from({ length: 60 }, (_, i) => (i + 1) * 5)

let keySeq = 0
const nextKey = () => `k${++keySeq}`

function blankLine(startMin, techId = '') {
  return { key: nextKey(), serviceId: '', techId, startMin, duration: 30, price: '', techRequested: false }
}

/**
 * Lines handed in from outside (e.g. "book next visit" after checkout):
 * [{ serviceId, serviceName, techId, duration, price }]. Each tech's services run
 * back to back from startMin; different techs start together (e.g. mani + pedi).
 */
function prefillLines(lines, startMin) {
  const nextFor = new Map()
  return lines.map(l => {
    const s = nextFor.get(l.techId) ?? startMin
    nextFor.set(l.techId, s + (l.duration || 30))
    return {
      ...blankLine(s, l.techId ?? ''),
      serviceId: l.serviceId ?? '', serviceName: l.serviceName, duration: l.duration || 30,
      price: l.price > 0 ? String(l.price) : '',
    }
  })
}

/** Build editable form state from an existing appointment. */
function fromAppointment(appt) {
  const guests = []
  for (const it of appt.items) {
    let g = guests.find(x => x.index === it.guest_index)
    if (!g) { g = { key: nextKey(), index: it.guest_index, name: it.guest_name ?? '', lines: [] }; guests.push(g) }
    const s = utcToSalon(it.start_at)
    g.lines.push({
      key: nextKey(),
      serviceId: it.service_id ?? '',
      serviceName: it.service_name,
      techId: it.tech_id,
      startMin: s.minutes,
      duration: Math.round((Date.parse(it.end_at) - Date.parse(it.start_at)) / 60000),
      price: String(it.price ?? ''),
      techRequested: it.tech_requested,
      flexible: !!it.flexible,
    })
  }
  guests.sort((a, b) => a.index - b.index)
  return {
    date: utcToSalon(appt.items[0]?.start_at ?? new Date()).date,
    guests,
  }
}

export default function AppointmentForm({
  t, appt, defaults, techs, archivedTechs = [], services, techServices, isManager, showFair = false, myTechId, maxGroupSize, cleanup = 5,
  withOverlapConfirm, onSaved, onCancel,
}) {
  // For looking up/showing who's on an EXISTING line, even if now inactive —
  // never used as the pick-list for a brand-new line (that stays `techs`).
  const allTechs = useMemo(() => [...techs, ...archivedTechs], [techs, archivedTechs])
  const isEdit = Boolean(appt)
  const initial = useMemo(() => (appt ? fromAppointment(appt) : null), [appt])

  const [date, setDate] = useState(initial?.date ?? defaults.date)
  const [guests, setGuests] = useState(() => initial?.guests ?? [{
    key: nextKey(), index: 0, name: '',
    lines: defaults.lines?.length
      ? prefillLines(defaults.lines, defaults.startMin)
      : [blankLine(defaults.startMin, defaults.techId ?? (isManager ? '' : myTechId ?? ''))],
  }])
  const [client, setClient] = useState(() => {
    if (!appt) return defaults.client ?? null
    if (appt.client_id) return { mode: 'existing', id: appt.client_id, name: appt.customer_name, phone: appt.customer_phone, email: appt.customer_email ?? '' }
    if (appt.source === 'walk_in' && !appt.customer_phone) return { mode: 'walkin' }
    return { mode: 'new', name: appt.customer_name, phone: appt.customer_phone ?? '', email: appt.customer_email ?? '' }
  })
  const [clientSearch, setClientSearch] = useState('')
  const [allClients, setAllClients] = useState([])
  const [customerNotes, setCustomerNotes] = useState(appt?.customer_notes ?? '')
  const [internalNotes, setInternalNotes] = useState(appt?.internal_notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { db.getClients().then(setAllClients) }, [])

  // Fair-share data for the chosen date (owner only — nobody else sees the suggestion)
  const [dayLoad, setDayLoad] = useState(null)
  useEffect(() => {
    if (!showFair || !date) return
    let cancelled = false
    db.getDayLoad(date).then(d => { if (!cancelled) setDayLoad({ date, ...d }) }).catch(() => {})
    return () => { cancelled = true }
  }, [date, showFair])

  const clientResults = useMemo(() => {
    const q = clientSearch.trim().toLowerCase()
    if (!q) return []
    const digits = q.replace(/\D/g, '')
    return allClients.filter(c =>
      c.name.toLowerCase().includes(q) || (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits)),
    ).slice(0, 8)
  }, [clientSearch, allClients])

  const qualifiedSet = useMemo(() => new Set(techServices.map(r => `${r.tech_id}:${r.service_id}`)), [techServices])
  const qualified = useCallback((techId, serviceId) => !serviceId || qualifiedSet.has(`${techId}:${serviceId}`), [qualifiedSet])

  const fairDay = useMemo(
    () => buildFairDay({ dayLoad, date, techs, techServices, cleanup, excludeApptId: appt?.id ?? null }),
    [dayLoad, date, techs, techServices, appt, cleanup],
  )

  /** Suggested qualified tech who is free for this line (Staff recommendation setting; null = nobody free). */
  function fairPickFor(gi, line) {
    const others = guests.flatMap((g, i) => g.lines
      .filter(x => x.key !== line.key && x.techId)
      .map(x => ({ techId: x.techId, start: x.startMin, end: x.startMin + x.duration, gi: i, price: Number(x.price) || 0, requested: !!x.techRequested })))
    return suggestTech(fairDay, {
      serviceId: line.serviceId, price: Number(line.price) || 0, start: line.startMin, end: line.startMin + line.duration, gi,
    }, others)
  }

  const techOptionsFor = (serviceId, currentTechId) => {
    const list = isManager ? techs : techs.filter(x => x.id === myTechId)
    const options = list.map(x => ({ id: x.id, label: qualified(x.id, serviceId) ? x.name : `${x.name} ${t.cal_notTrained}` }))
    // This line's current tech went inactive since it was booked — show them
    // (clearly marked) so the dropdown doesn't just look blank, and so picking
    // anyone else from the normal (active-only) list above still works.
    if (currentTechId && !list.some(x => x.id === currentTechId)) {
      const inactiveTech = archivedTechs.find(x => x.id === currentTechId)
      if (inactiveTech) options.unshift({ id: inactiveTech.id, label: `${inactiveTech.name} (${t.ar_archived})` })
    }
    return options
  }

  const serviceOptions = useMemo(
    () => services.map(s => ({ id: s.id, label: `${s.name} — ${formatDuration(s.duration_min ?? 30)}${s.price > 0 ? ` · ${fmt(s.price)}` : ''}` })),
    [services],
  )

  // ── Mutators ──
  function updateGuest(gKey, patch) {
    setGuests(gs => gs.map(g => (g.key === gKey ? { ...g, ...patch } : g)))
  }

  function updateLine(gKey, lKey, patch) {
    setGuests(gs => gs.map(g => g.key !== gKey ? g : {
      ...g,
      lines: g.lines.map(l => {
        if (l.key !== lKey) return l
        const next = { ...l, ...patch }
        if (patch.serviceId !== undefined) {
          const svc = services.find(s => s.id === patch.serviceId)
          if (svc) {
            next.duration = svc.duration_min ?? 30
            next.price = svc.price > 0 ? String(svc.price) : ''
            next.serviceName = svc.name
          }
        }
        return next
      }),
    }))
  }

  function addLine(gKey) {
    setGuests(gs => gs.map(g => {
      if (g.key !== gKey) return g
      const last = g.lines[g.lines.length - 1]
      return { ...g, lines: [...g.lines, blankLine(last ? last.startMin + last.duration : defaults.startMin, last?.techId ?? '')] }
    }))
  }

  function removeLine(gKey, lKey) {
    setGuests(gs => gs.map(g => (g.key !== gKey ? g : { ...g, lines: g.lines.filter(l => l.key !== lKey) })))
  }

  function addGuest() {
    const firstStart = guests[0]?.lines[0]?.startMin ?? defaults.startMin
    setGuests(gs => [...gs, { key: nextKey(), index: gs.length, name: '', lines: [blankLine(firstStart, isManager ? '' : myTechId ?? '')] }])
  }

  function removeGuest(gKey) {
    setGuests(gs => gs.filter(g => g.key !== gKey).map((g, i) => ({ ...g, index: i })))
  }

  // ── Save ──
  async function handleSave(e) {
    e.preventDefault()
    setError('')
    if (!client) { setError(t.cal_errClient); return }
    if (client.mode === 'new' && !client.name.trim()) { setError(t.cal_errClientName); return }
    const lines = guests.flatMap(g => g.lines.map(l => ({ g, l })))
    if (lines.length === 0 || lines.some(({ l }) => !l.serviceId || !l.techId)) { setError(t.cal_errNoServices); return }

    setSaving(true)
    try {
      // Resolve the client record
      let clientId = null
      let name = 'Walk-in', phone = '', email = null
      if (client.mode === 'existing') {
        clientId = client.id; name = client.name; phone = client.phone ?? ''; email = client.email || null
      } else if (client.mode === 'new') {
        name = client.name.trim(); phone = client.phone.trim(); email = client.email.trim() || null
        const match = phone ? await db.findClientByPhone(phone) : null
        if (match) clientId = match.id
        else {
          const saved = await db.addClient({ name, phone, email: email ?? '', notes: '' })
          clientId = saved?.id ?? null
        }
      }

      const items = lines.map(({ g, l }) => {
        const svc = services.find(s => s.id === l.serviceId)
        return {
          guest_index: g.index,
          guest_name: g.index > 0 ? (g.name.trim() || null) : null,
          service_id: l.serviceId,
          service_name: svc?.name ?? l.serviceName ?? 'Service',
          tech_id: l.techId,
          tech_requested: l.techRequested && !l.flexible,
          flexible: !!l.flexible && !l.techRequested,
          start_at: salonToUtc(date, l.startMin).toISOString(),
          end_at: salonToUtc(date, l.startMin + l.duration).toISOString(),
          price: parseFloat(l.price) || 0,
        }
      })

      const fields = {
        client_id: clientId,
        customer_name: name,
        customer_phone: phone,
        customer_email: email,
        customer_notes: customerNotes.trim() || null,
        internal_notes: internalNotes.trim() || null,
        total_price: items.reduce((s, it) => s + it.price, 0),
      }

      let id = appt?.id
      const done = await withOverlapConfirm(async allowOverlap => {
        if (isEdit) {
          await db.updateAppointment(appt.id, fields, items, { allowOverlap })
        } else {
          const row = await db.createAppointment(
            { ...fields, source: client.mode === 'walkin' ? 'walk_in' : 'staff', status: 'booked' },
            items, { allowOverlap },
          )
          id = row.id
        }
      })
      if (done) onSaved(id)
      else setSaving(false)
    } catch (err) {
      setError(err.message || 'Failed to save')
      setSaving(false)
    }
  }

  const total = guests.reduce((s, g) => s + g.lines.reduce((x, l) => x + (parseFloat(l.price) || 0), 0), 0)

  return (
    <form onSubmit={handleSave} className="flex flex-col h-full">
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
        <h2 className="text-lg font-bold text-gray-900">{isEdit ? t.cal_editAppt : t.cal_newAppt}</h2>
        <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-700"><X size={20} /></button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
        {/* ── Client ── */}
        <section>
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.cal_client}</h3>
          {client?.mode === 'existing' || client?.mode === 'walkin' ? (
            <div className="flex items-center justify-between p-3 bg-pink-50 rounded-lg">
              <div>
                <p className="font-medium text-gray-900">{client.mode === 'walkin' ? t.cal_walkIn : client.name}</p>
                {client.phone && <p className="text-xs text-gray-500">{client.phone}</p>}
              </div>
              <button type="button" onClick={() => setClient(null)} className="text-xs text-pink-600 hover:underline">{t.cal_change}</button>
            </div>
          ) : client?.mode === 'new' ? (
            <div className="flex flex-col gap-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
              <div className="flex justify-between items-center">
                <span className="text-xs font-medium text-gray-600 flex items-center gap-1"><UserPlus size={13} /> {t.cal_newClient.replace('+ ', '')}</span>
                <button type="button" onClick={() => setClient(null)} className="text-xs text-gray-500 hover:underline">{t.cal_cancel}</button>
              </div>
              <input placeholder={t.cal_name} value={client.name} onChange={e => setClient(c => ({ ...c, name: nameCase(e.target.value) }))} className={INPUT} autoFocus />
              <PhoneField placeholder={t.cal_phone} value={client.phone} onChange={v => setClient(c => ({ ...c, phone: v }))} className={INPUT} />
              <input type="email" placeholder={t.cal_email} value={client.email} onChange={e => setClient(c => ({ ...c, email: emailCase(e.target.value) }))} className={INPUT} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <input placeholder={t.cal_searchClient} value={clientSearch} onChange={e => setClientSearch(e.target.value)} className={INPUT} />
                {clientResults.length > 0 && (
                  <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
                    {clientResults.map(c => (
                      <button key={c.id} type="button"
                        onClick={() => { setClient({ mode: 'existing', id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '' }); setClientSearch('') }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between gap-2">
                        <span className="font-medium truncate">{c.name}</span>
                        {c.phone && <span className="text-gray-400 shrink-0">{c.phone}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button type="button" className="text-pink-600 hover:underline"
                  onClick={() => {
                    const q = clientSearch.trim()
                    const isPhone = /^[\d\s()+-]+$/.test(q) && q.replace(/\D/g, '').length >= 3
                    setClient({ mode: 'new', name: isPhone ? '' : q, phone: isPhone ? displayPhone(q) : '', email: '' })
                    setClientSearch('')
                  }}>
                  {t.cal_newClient}
                </button>
                <span className="text-gray-300">|</span>
                <button type="button" className="text-gray-500 hover:underline" onClick={() => setClient({ mode: 'walkin' })}>{t.cal_walkInClient}</button>
              </div>
            </div>
          )}
        </section>

        {/* ── Date ── */}
        <section>
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.cal_date}</h3>
          <input type="date" required value={date} onChange={e => setDate(e.target.value)} className={`${SMALL} w-48`} />
        </section>

        {/* ── Guests & services ── */}
        {guests.map((g, gi) => (
          <section key={g.key} className={guests.length > 1 ? 'border border-gray-200 rounded-xl p-3' : ''}>
            <div className="flex items-center justify-between mb-2">
              {guests.length > 1 || gi > 0 ? (
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide shrink-0">{t.cal_guest} {gi + 1}</h3>
                  {gi > 0 && (
                    <input value={g.name} placeholder={t.cal_name} onChange={e => updateGuest(g.key, { name: nameCase(e.target.value) })}
                      className="flex-1 min-w-0 border-b border-gray-200 px-1 py-0.5 text-sm focus:outline-none focus:border-pink-500" />
                  )}
                </div>
              ) : (
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.cal_service}</h3>
              )}
              {gi > 0 && (
                <button type="button" onClick={() => removeGuest(g.key)} className="text-xs text-gray-400 hover:text-red-500 ml-2">{t.cal_removeGuest}</button>
              )}
            </div>

            <div className="flex flex-col gap-3">
              {g.lines.map(l => {
                const warn = l.serviceId && l.techId && !qualified(l.techId, l.serviceId)
                return (
                  <div key={l.key} className="bg-gray-50 rounded-lg p-2.5 flex flex-col gap-2">
                    <div className="flex gap-2 items-start">
                      <SearchableSelect value={l.serviceId} onChange={v => updateLine(g.key, l.key, { serviceId: v })}
                        options={serviceOptions} placeholder={t.cal_service} className="flex-1 min-w-0" />
                      {g.lines.length > 1 && (
                        <button type="button" onClick={() => removeLine(g.key, l.key)} className="p-2 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <SearchableSelect value={l.techId} onChange={v => updateLine(g.key, l.key, { techId: v })}
                        options={techOptionsFor(l.serviceId, l.techId)} placeholder={t.cal_tech} className="col-span-2 sm:col-span-1" />
                      <select value={l.startMin} onChange={e => updateLine(g.key, l.key, { startMin: +e.target.value })} className={SMALL} title={t.cal_start}>
                        {!TIME_OPTIONS.includes(l.startMin) && <option value={l.startMin}>{formatMinutes(l.startMin)}</option>}
                        {TIME_OPTIONS.map(m => <option key={m} value={m}>{formatMinutes(m)}</option>)}
                      </select>
                      <select value={l.duration} onChange={e => updateLine(g.key, l.key, { duration: +e.target.value })} className={SMALL} title={t.cal_duration}>
                        {!DURATIONS.includes(l.duration) && <option value={l.duration}>{formatDuration(l.duration)}</option>}
                        {DURATIONS.map(m => <option key={m} value={m}>{formatDuration(m)}</option>)}
                      </select>
                      <div className="relative">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-sm text-gray-400">$</span>
                        <input type="number" step="0.01" min="0" value={l.price} onChange={e => updateLine(g.key, l.key, { price: e.target.value })}
                          className={`${SMALL} w-full pl-5`} title={t.cal_price} />
                      </div>
                    </div>
                    <QuickPriceChips prices={quickPricesOf(services.find(s => s.id === l.serviceId && !(s.price > 0)))}
                      current={l.price} onPick={p => updateLine(g.key, l.key, { price: String(p) })} />
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-500">{formatMinutes(l.startMin)} – {formatMinutes(l.startMin + l.duration)}</span>
                      <label className="flex items-center gap-1.5 text-gray-600 cursor-pointer">
                        <input type="checkbox" checked={l.techRequested} onChange={e => updateLine(g.key, l.key, { techRequested: e.target.checked, ...(e.target.checked ? { flexible: false } : {}) })} className="rounded" />
                        {t.cal_requested}
                      </label>
                      {(dayLoad?.flexAny || l.flexible) && (
                        <label className="flex items-center gap-1.5 text-indigo-700 cursor-pointer" title={t.cal_anyTagT}>
                          <input type="checkbox" checked={!!l.flexible} onChange={e => updateLine(g.key, l.key, { flexible: e.target.checked, ...(e.target.checked ? { techRequested: false } : {}) })} className="rounded" />
                          {t.cal_anyTech}
                        </label>
                      )}
                    </div>
                    {warn && <p className="text-xs text-amber-700">{allTechs.find(x => x.id === l.techId)?.name} {t.cal_notTrained}</p>}
                    {fairDay && l.serviceId && <FairPick t={t} pick={fairPickFor(gi, l)} current={l.techId} techs={techs}
                      onUse={id => updateLine(g.key, l.key, { techId: id })} />}
                  </div>
                )
              })}
              <button type="button" onClick={() => addLine(g.key)} className="flex items-center gap-1 text-sm text-pink-600 hover:text-pink-800 w-fit">
                <Plus size={14} /> {t.cal_addService.replace('+ ', '')}
              </button>
            </div>
          </section>
        ))}

        {guests.length < maxGroupSize && (
          <button type="button" onClick={addGuest} className="flex items-center gap-1 text-sm text-gray-600 hover:text-pink-700 w-fit -mt-2">
            <UserPlus size={14} /> {t.cal_addGuest.replace('+ ', '')}
          </button>
        )}

        {/* ── Notes ── */}
        <section className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.cal_clientNotes}</label>
          <textarea rows={2} value={customerNotes} onChange={e => setCustomerNotes(e.target.value)} className={INPUT} />
          <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide mt-1">{t.cal_staffNotes}</label>
          <textarea rows={2} value={internalNotes} onChange={e => setInternalNotes(e.target.value)} className={INPUT} />
        </section>
      </div>

      <div className="border-t border-gray-200 px-5 py-3 flex items-center gap-3 bg-white">
        <div className="flex-1">
          <p className="text-xs text-gray-500">{t.cal_total}</p>
          <p className="text-lg font-bold text-gray-900">{fmt(total)}</p>
        </div>
        <button type="button" onClick={onCancel} className="border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.cal_cancel}</button>
        <button type="submit" disabled={saving} className="bg-pink-600 text-white rounded-lg px-5 py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
          {saving ? t.cal_saving : t.cal_save}
        </button>
      </div>
      {error && <p className="text-sm text-red-600 px-5 pb-3 -mt-1">{error}</p>}
    </form>
  )
}

function FairPick({ t, pick, current, techs, onUse }) {
  if (!pick) return <p className="flex items-center gap-1.5 text-xs text-gray-400"><Scale size={12} /> {t.cal_noFreeTech}</p>
  if (pick === current) return <p className="flex items-center gap-1.5 text-xs text-green-700"><Check size={12} /> {t.cal_fairPickOk}</p>
  return (
    <p className="flex items-center gap-1.5 text-xs text-gray-600 flex-wrap">
      <Scale size={12} className="text-pink-600" /> {t.cal_fairPick}
      <strong className="text-gray-900">{techs.find(x => x.id === pick)?.name}</strong>
      <button type="button" onClick={() => onUse(pick)} className="text-pink-600 font-semibold hover:underline">{t.cal_useTech}</button>
    </p>
  )
}

function QuickPriceChips({ prices, current, onPick }) {
  if (!prices.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {prices.map(p => (
        <button key={p} type="button" onClick={() => onPick(p)}
          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${Number(current) === p ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-400'}`}>
          ${p % 1 ? p.toFixed(2) : p}
        </button>
      ))}
    </div>
  )
}
