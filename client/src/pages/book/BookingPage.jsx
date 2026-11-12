import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Plus, UserPlus, X, Loader2, CalendarCheck, Clock, Sparkles } from 'lucide-react'
import { fmt, formatPhone } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes, formatDuration } from '../../utils/schedule.mjs'
import { bookingApi, loadSavedContact, saveContact, forgetContact } from './bookingApi.js'
import BookShell from './BookShell.jsx'
import DateTimePicker from './DateTimePicker.jsx'

const STEPS = ['services', 'techs', 'time', 'details', 'done']
const TITLES = { services: 'Select services', techs: 'Select professional', time: 'Select time', details: 'Review & confirm', done: 'Booking confirmed' }
const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

const newGuest = () => ({ name: '', serviceIds: [], techs: {} })

// Services priced $0 in the catalog are "custom price" — set by staff at checkout.
const priceText = p => (p > 0 ? fmt(p) : 'TBD')
const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')

export default function BookingPage() {
  const [config, setConfig] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [step, setStep] = useState('services')
  const [guests, setGuests] = useState([newGuest()])
  const [activeGuest, setActiveGuest] = useState(0)
  const [category, setCategory] = useState(null)
  const [slot, setSlot] = useState(null)
  const [slotRefresh, setSlotRefresh] = useState(0)
  const [timeError, setTimeError] = useState('')
  const [customer, setCustomer] = useState(() => ({ firstName: '', lastName: '', phone: '', email: '', ...loadSavedContact(), notes: '', website: '' }))
  const [remembered, setRemembered] = useState(() => Boolean(loadSavedContact()))
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [result, setResult] = useState(null)

  function loadConfig() {
    bookingApi('config')
      .then(c => { setConfig(c); setLoadError('') })
      .catch(err => setLoadError(err.message))
  }
  useEffect(loadConfig, [])

  useEffect(() => { window.scrollTo(0, 0) }, [step])

  const services = useMemo(() => config?.services ?? [], [config])
  const serviceMap = useMemo(() => new Map(services.map(s => [s.id, s])), [services])
  const techMap = useMemo(() => new Map((config?.techs ?? []).map(t => [t.id, t])), [config])
  const categories = useMemo(() => [...new Set(services.map(s => s.category))], [services])
  const currentCategory = category ?? categories[0]

  const total = guests.reduce((s, g) => s + g.serviceIds.reduce((x, id) => x + (serviceMap.get(id)?.price ?? 0), 0), 0)
  const serviceCount = guests.reduce((s, g) => s + g.serviceIds.length, 0)
  const priceVaries = guests.some(g => g.serviceIds.some(id => !(serviceMap.get(id)?.price > 0)))
  const allGuestsHaveServices = guests.every(g => g.serviceIds.length > 0)

  const payloadGuests = guests.map(g => ({
    name: g.name,
    lines: g.serviceIds.map(id => ({ serviceId: id, techId: g.techs[id] ?? null })),
  }))

  // ── Guest / service editing ──
  function toggleService(id) {
    setSlot(null)
    setGuests(gs => gs.map((g, i) => {
      if (i !== activeGuest) return g
      const has = g.serviceIds.includes(id)
      const techs = { ...g.techs }
      if (has) delete techs[id]
      return { ...g, serviceIds: has ? g.serviceIds.filter(x => x !== id) : [...g.serviceIds, id], techs }
    }))
  }

  function addGuest() {
    setGuests(gs => [...gs, newGuest()])
    setActiveGuest(guests.length)
    setSlot(null)
  }

  function removeGuest(i) {
    setGuests(gs => gs.filter((_, idx) => idx !== i))
    setActiveGuest(0)
    setSlot(null)
  }

  function setTech(gi, serviceId, techId) {
    setSlot(null)
    setGuests(gs => gs.map((g, i) => (i === gi ? { ...g, techs: { ...g.techs, [serviceId]: techId } } : g)))
  }

  function back() {
    const i = STEPS.indexOf(step)
    if (i > 0) setStep(STEPS[i - 1])
  }

  // ── Submit ──
  async function submit(e) {
    e.preventDefault()
    setSubmitError('')
    setSubmitting(true)
    try {
      const res = await bookingApi('book', {
        guests: payloadGuests, date: slot.date, start: slot.start,
        customer: { ...customer, phone: customer.phone }, website: customer.website,
      })
      saveContact(customer)
      setRemembered(true)
      setResult(res.summary)
      setStep('done')
    } catch (err) {
      if (err.code === 'TAKEN') {
        setTimeError(err.message)
        setSlot(null)
        setSlotRefresh(k => k + 1)
        setStep('time')
      } else if (err.code === 'STALE') {
        setSubmitError(err.message)
        loadConfig()
      } else {
        setSubmitError(err.message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  function startOver() {
    setGuests([newGuest()]); setActiveGuest(0); setSlot(null); setResult(null)
    setCustomer(c => ({ ...c, notes: '' }))
    setStep('services')
    loadConfig()
  }

  // ── Loading / closed states ──
  if (loadError) {
    return (
      <BookShell title="Book online">
        <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center">
          <p className="text-gray-700">{loadError}</p>
          <button onClick={loadConfig} className="mt-4 text-sm font-semibold text-pink-600 hover:underline">Try again</button>
        </div>
      </BookShell>
    )
  }
  if (!config) {
    return (
      <BookShell title="Book online">
        <div className="flex items-center justify-center gap-2 py-20 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading…</div>
      </BookShell>
    )
  }
  if (!config.enabled || services.length === 0) {
    return (
      <BookShell salonName={config.salonName} title="Book online">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
          <CalendarCheck className="mx-auto text-pink-500 mb-3" size={36} />
          <p className="font-semibold text-gray-900">Online booking isn't available right now</p>
          <p className="text-sm text-gray-500 mt-1">Please call the salon to book your appointment.</p>
        </div>
      </BookShell>
    )
  }

  const summaryLines = guests.map((g, gi) => ({
    label: gi === 0 ? 'You' : (g.name || `Guest ${gi + 1}`),
    items: g.serviceIds.map(id => ({ svc: serviceMap.get(id), tech: techMap.get(g.techs[id]) })),
  }))

  // ── Footer per step ──
  let footer = null
  if (step === 'services') {
    footer = (
      <FooterBar
        left={serviceCount ? <><span className="font-bold text-gray-900">{totalText(total, priceVaries)}</span><span className="text-xs text-gray-500 block">{serviceCount} service{serviceCount === 1 ? '' : 's'}{guests.length > 1 ? ` · ${guests.length} people` : ''}</span></> : <span className="text-sm text-gray-500">Choose a service</span>}
        disabled={!allGuestsHaveServices}
        onClick={() => setStep('techs')}
        label="Continue"
      />
    )
  } else if (step === 'techs') {
    footer = <FooterBar left={<span className="font-bold text-gray-900">{totalText(total, priceVaries)}</span>} onClick={() => { setTimeError(''); setStep('time') }} label="Continue" />
  } else if (step === 'time') {
    footer = (
      <FooterBar
        left={slot ? <><span className="font-bold text-gray-900">{formatMinutes(slot.start)}</span><span className="text-xs text-gray-500 block">{formatDateLabel(slot.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span></> : <span className="text-sm text-gray-500">Choose a time</span>}
        disabled={!slot}
        onClick={() => setStep('details')}
        label="Continue"
      />
    )
  }

  return (
    <BookShell salonName={config.salonName} title={TITLES[step]} onBack={step !== 'services' && step !== 'done' ? back : null} footer={footer}>
      {step !== 'done' && <Progress step={step} />}

      {/* ── 1. Services ── */}
      {step === 'services' && (
        <div>
          {config.maxGroup > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-3 -mx-4 px-4">
              {guests.map((g, i) => (
                <div key={i} className={`flex items-center shrink-0 rounded-full border text-sm font-medium ${i === activeGuest ? 'bg-gray-900 border-gray-900 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>
                  <button type="button" onClick={() => setActiveGuest(i)} className="pl-3 pr-2 py-1.5">
                    {i === 0 ? 'Me' : `Guest ${i + 1}`}
                    {g.serviceIds.length > 0 && <span className="opacity-70"> · {g.serviceIds.length}</span>}
                  </button>
                  {i > 0 && <button type="button" onClick={() => removeGuest(i)} className="pr-2 opacity-70 hover:opacity-100" aria-label="Remove guest"><X size={14} /></button>}
                  {i === 0 && <span className="pr-1" />}
                </div>
              ))}
              {guests.length < config.maxGroup && (
                <button type="button" onClick={addGuest} className="flex items-center gap-1 shrink-0 rounded-full border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:border-pink-400 hover:text-pink-600">
                  <UserPlus size={14} /> Add guest
                </button>
              )}
            </div>
          )}
          {guests.length > 1 && (
            <p className="text-xs text-gray-500 mb-3">Choosing for <strong>{activeGuest === 0 ? 'you' : `guest ${activeGuest + 1}`}</strong>. Everyone in the group starts at the same time.</p>
          )}

          <div className="flex gap-2 overflow-x-auto pb-3 -mx-4 px-4 sticky top-14 bg-gray-50 z-10 pt-1">
            {categories.map(c => (
              <button key={c} type="button" onClick={() => setCategory(c)}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-medium border ${c === currentCategory ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-pink-300'}`}>
                {c}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
            {services.filter(s => s.category === currentCategory).map(s => {
              const on = guests[activeGuest].serviceIds.includes(s.id)
              return (
                <button key={s.id} type="button" onClick={() => toggleService(s.id)} aria-pressed={on}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors ${on ? 'bg-pink-50' : 'hover:bg-gray-50'}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-gray-900 leading-snug">{s.name}</p>
                    <p className="text-[13px] text-gray-500 leading-snug">
                      {formatDuration(s.duration)} · <span className="font-medium text-gray-800">{priceText(s.price)}</span>
                    </p>
                    {s.description && (
                      <p className={`text-[12px] text-gray-500 leading-snug mt-0.5 whitespace-pre-line ${on ? '' : 'line-clamp-2'}`}>
                        {s.description}
                      </p>
                    )}
                  </div>
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-pink-600 text-white' : 'border border-gray-300 text-gray-500'}`}>
                    {on ? <Check size={15} /> : <Plus size={15} />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── 2. Professionals ── */}
      {step === 'techs' && (
        <div className="flex flex-col gap-6">
          {guests.map((g, gi) => (
            <div key={gi}>
              {guests.length > 1 && <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{gi === 0 ? 'You' : `Guest ${gi + 1}`}</p>}
              <div className="flex flex-col gap-4">
                {g.serviceIds.map(id => {
                  const svc = serviceMap.get(id)
                  const options = (config.techs ?? []).filter(t => t.serviceIds.includes(id))
                  const chosen = g.techs[id] ?? null
                  return (
                    <div key={id} className="bg-white rounded-2xl border border-gray-200 p-4">
                      <p className="font-semibold text-gray-900">{svc?.name}</p>
                      <p className="text-xs text-gray-500 mb-3">{formatDuration(svc?.duration ?? 30)}</p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        <TechChoice active={chosen === null} onClick={() => setTech(gi, id, null)} name="Any" sub="Most availability" icon={<Sparkles size={18} />} />
                        {options.map(t => (
                          <TechChoice key={t.id} active={chosen === t.id} onClick={() => setTech(gi, id, t.id)} name={t.name} sub={t.bio} color={t.color} />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 3. Time ── */}
      {step === 'time' && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4">
          {timeError && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-3">{timeError}</p>}
          <DateTimePicker
            today={config.today}
            lastDate={config.lastDate}
            refreshKey={slotRefresh}
            selected={slot}
            onSelect={s => { setSlot(s); setTimeError('') }}
            fetchSlots={(from, days) => bookingApi('availability', { guests: payloadGuests, from, days })}
          />
        </div>
      )}

      {/* ── 4. Details ── */}
      {step === 'details' && slot && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-4">
            <div className="flex items-start gap-3 pb-3 border-b border-gray-100">
              <Clock size={18} className="text-pink-600 mt-0.5" />
              <div>
                <p className="font-semibold text-gray-900">{formatDateLabel(slot.date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
                <p className="text-sm text-gray-600">{formatMinutes(slot.start)}</p>
              </div>
            </div>
            {summaryLines.map((g, gi) => (
              <div key={gi} className="pt-3">
                {guests.length > 1 && <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{g.label}</p>}
                {g.items.map(({ svc, tech }) => (
                  <div key={svc.id} className="flex justify-between gap-3 py-1 text-sm">
                    <span className="text-gray-800">{svc.name}<span className="text-gray-400"> · {tech ? tech.name : 'Any professional'}</span></span>
                    <span className="text-gray-900 font-medium whitespace-nowrap">{priceText(svc.price)}</span>
                  </div>
                ))}
              </div>
            ))}
            <div className="flex justify-between pt-3 mt-2 border-t border-gray-100 font-bold text-gray-900">
              <span>Total</span><span>{totalText(total, priceVaries)}</span>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Plus tax. Pay at the salon.{priceVaries && ' TBD prices are set at the salon.'}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-gray-900">Your details</p>
              {remembered && customer.firstName && (
                <button type="button" className="text-xs text-gray-500 hover:text-pink-600 hover:underline"
                  onClick={() => {
                    forgetContact()
                    setRemembered(false)
                    setCustomer(c => ({ ...c, firstName: '', lastName: '', phone: '', email: '' }))
                  }}>
                  Not {customer.firstName}? Clear
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input required autoComplete="given-name" placeholder="First name" value={customer.firstName}
                onChange={e => setCustomer(c => ({ ...c, firstName: e.target.value }))} className={INPUT} />
              <input required autoComplete="family-name" placeholder="Last name" value={customer.lastName}
                onChange={e => setCustomer(c => ({ ...c, lastName: e.target.value }))} className={INPUT} />
            </div>
            <input required type="tel" autoComplete="tel" placeholder="Mobile number" value={customer.phone}
              onChange={e => setCustomer(c => ({ ...c, phone: formatPhone(e.target.value) }))}
              onBlur={e => { const d = e.target.value.replace(/\D/g, ''); if (d.length === 10) setCustomer(c => ({ ...c, phone: formatPhone('1' + d) })) }}
              className={INPUT} />
            <input required type="email" autoComplete="email" placeholder="Email" value={customer.email}
              onChange={e => setCustomer(c => ({ ...c, email: e.target.value }))} className={INPUT} />
            {guests.length > 1 && guests.slice(1).map((g, i) => (
              <input key={i} placeholder={`Guest ${i + 2} name (optional)`} value={g.name}
                onChange={e => setGuests(gs => gs.map((x, idx) => (idx === i + 1 ? { ...x, name: e.target.value } : x)))} className={INPUT} />
            ))}
            <textarea rows={2} placeholder="Notes for the salon (optional)" value={customer.notes} maxLength={500}
              onChange={e => setCustomer(c => ({ ...c, notes: e.target.value }))} className={INPUT} />
            {/* Honeypot: hidden from people, bots fill it in */}
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={customer.website}
              onChange={e => setCustomer(c => ({ ...c, website: e.target.value }))}
              className="absolute -left-[9999px] w-px h-px opacity-0" name="website" />
          </div>

          <p className="text-xs text-gray-500 px-1">
            You can cancel or reschedule online up to {config.cutoffHours} hours before your appointment
            using your phone number and last name.
          </p>

          {submitError && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{submitError}</p>}

          <button type="submit" disabled={submitting}
            className="w-full bg-pink-600 text-white rounded-xl py-3.5 text-base font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
            {submitting && <Loader2 size={18} className="animate-spin" />} Book appointment
          </button>
        </form>
      )}

      {/* ── 5. Done ── */}
      {step === 'done' && result && (
        <div className="flex flex-col gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center">
            <div className={`w-14 h-14 rounded-full mx-auto flex items-center justify-center mb-3 ${result.status === 'pending' ? 'bg-amber-100' : 'bg-green-100'}`}>
              {result.status === 'pending' ? <Clock className="text-amber-600" size={28} /> : <Check className="text-green-600" size={28} />}
            </div>
            <p className="text-xl font-bold text-gray-900">{result.status === 'pending' ? 'Request received' : "You're booked!"}</p>
            <p className="text-sm text-gray-600 mt-1">
              {result.status === 'pending'
                ? 'The salon will review your booking and confirm it shortly.'
                : 'We look forward to seeing you.'}
            </p>
          </div>
          <BookingSummary summary={result} />
          <div className="bg-pink-50 rounded-2xl p-4 text-sm text-pink-900">
            Need to change something? Go to <Link to="/book/manage" className="font-semibold underline">Manage booking</Link> and
            enter your phone number and last name.
          </div>
          <button onClick={startOver} className="w-full border border-gray-300 bg-white rounded-xl py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50">
            Book another appointment
          </button>
        </div>
      )}
    </BookShell>
  )
}

function Progress({ step }) {
  const idx = STEPS.indexOf(step)
  return (
    <div className="flex gap-1.5 mb-5">
      {STEPS.slice(0, 4).map((s, i) => (
        <div key={s} className={`h-1 flex-1 rounded-full ${i <= idx ? 'bg-pink-600' : 'bg-gray-200'}`} />
      ))}
    </div>
  )
}

function FooterBar({ left, onClick, disabled, label }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">{left}</div>
      <button type="button" onClick={onClick} disabled={disabled}
        className="bg-pink-600 text-white rounded-xl px-8 py-3 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
        {label}
      </button>
    </div>
  )
}

function TechChoice({ active, onClick, name, sub, color, icon }) {
  return (
    <button type="button" onClick={onClick}
      className={`rounded-2xl border p-2.5 text-center transition-colors ${active ? 'border-pink-500 ring-1 ring-pink-500 bg-pink-50' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
      <span className="w-11 h-11 rounded-full mx-auto flex items-center justify-center font-bold text-gray-800 mb-1.5"
        style={{ background: color ?? '#fce7f3' }}>
        {icon ?? name.slice(0, 1).toUpperCase()}
      </span>
      <span className="block text-sm font-semibold text-gray-900 truncate">{name}</span>
      {sub && <span className="block text-[11px] text-gray-500 leading-tight line-clamp-2">{sub}</span>}
    </button>
  )
}

/** Read-only booking summary (shared shape with the API's `summarize`). */
export function BookingSummary({ summary, children }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      <div className="flex items-start gap-3 pb-3 border-b border-gray-100">
        <CalendarCheck size={18} className="text-pink-600 mt-0.5" />
        <div>
          <p className="font-semibold text-gray-900">{formatDateLabel(summary.date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <p className="text-sm text-gray-600">{formatMinutes(summary.start)} – {formatMinutes(summary.end)}</p>
        </div>
      </div>
      {summary.guests.map(g => (
        <div key={g.index} className="pt-3">
          {summary.guests.length > 1 && <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{g.name}</p>}
          {g.services.map((s, i) => (
            <div key={i} className="flex justify-between gap-3 py-1 text-sm">
              <span className="text-gray-800">{s.name}<span className="text-gray-400"> · {s.tech} · {formatMinutes(s.start)}</span></span>
              <span className="text-gray-900 font-medium whitespace-nowrap">{priceText(s.price)}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="flex justify-between pt-3 mt-2 border-t border-gray-100 font-semibold text-gray-900 text-sm">
        <span>Total</span><span>{totalText(summary.total, summary.guests.some(g => g.services.some(x => !(x.price > 0))))}</span>
      </div>
      {children}
    </div>
  )
}
