import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Plus, UserPlus, X, Loader2, CalendarCheck, ChevronDown, Sparkles, Users, ArrowDownUp, AlertTriangle, Image as ImageIcon, Trash2 } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import ReferralField from './ReferralField.jsx'
import PhoneField from '../../components/PhoneField.jsx'
import { splitPhone, formatNational } from '../../utils/phone.mjs'
import { formatDateLabel, formatMinutes, formatDuration } from '../../utils/schedule.mjs'
import { bookingApi, loadSavedContact, saveContact, forgetContact, getSession, clearSession, loadFavouriteTechs } from './bookingApi.js'
import { ReviewCard } from './ReviewCard.jsx'
import GuestDone from './GuestDone.jsx'
import { CreateAccountForm, MarketingCheckbox, GoogleButton, OrDivider } from './AccountForms.jsx'
import TechAvatar from './TechAvatar.jsx'
import BookShell from './BookShell.jsx'
import { AccentText } from './BookTheme.jsx'
import { pushBookingComplete } from './gtm.js'
import DateTimePicker from './DateTimePicker.jsx'
import WaitlistCard from './WaitlistCard.jsx'
import ScrollRow from './ScrollRow.jsx'
import { parseRebook } from '../../utils/rebook.mjs'
import ConfirmationCard from './ConfirmationCard.jsx'
import { creditsFor } from '../../utils/pointsBar.mjs'
import { promoLabel } from '../../utils/promo.mjs'
import { emailCase, nameCase } from '../../utils/textCase.mjs'

// Professionals are chosen on the time step (solo and groups), so the slots update live.
const STEPS = ['services', 'time', 'details', 'done']
const TITLES = { services: 'Select services', time: 'Professional & time', details: 'Review & confirm', done: 'Booking confirmed' }
const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

// A guest's picks are a list of items: each a main service + its chosen add-ons.
// Add-ons are done by the main's tech, so `techs` is keyed by the main's id only.
const newGuest = () => ({ name: '', items: [], techs: {} })
const guestServiceIds = g => g.items.flatMap(it => [it.mainId, ...it.addonIds])

// "Take turns" — how long a group is willing to stay, in minutes.
const STAY_OPTIONS = [120, 180, 240, 300, 360]
const DEFAULT_STAY = 180

// Services priced $0 in the catalog are "custom price" — set by staff at checkout.
// "1 416-555-0142" → "416-555-0142" (other countries keep their +code)
function shortPhone(v) {
  const { cc, national } = splitPhone(v || '')
  return cc === '1' && national ? formatNational('1', national) : v
}
const priceText = p => (p > 0 ? fmt(p) : 'TBD')
const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')
const round2 = n => Math.round(n * 100) / 100

// Group an ordered add-on list by category (already ordered by the API —
// category sort_order, then service order/name — so this just clusters it,
// it doesn't re-sort).
function groupByCategory(list) {
  const order = []
  const byCat = new Map()
  for (const item of list) {
    if (!byCat.has(item.category)) { byCat.set(item.category, []); order.push(item.category) }
    byCat.get(item.category).push(item)
  }
  return order.map(cat => [cat, byCat.get(cat)])
}

// Part-way through a booking when someone leaves for "Continue with Google": kept in this tab only for
// the round trip (30 minutes), then restored on /book?resume=1.
const DRAFT_KEY = 'book_draft_v1'
function readDraft() {
  try {
    if (!new URLSearchParams(window.location.search).has('resume')) return null
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null')
    return d && Date.now() - d.at < 30 * 60000 && Array.isArray(d.guests) && d.guests.length ? d : null
  } catch { return null }
}

// Service picks are also kept on this device for 3 hours, so closing the tab by accident (or a phone reloading the page)
// doesn't lose a 3-guest cart. Only services, add-ons, guest names and chosen professionals: no contact details, no time.
const PICKS_KEY = 'book_picks_v1'
const PICKS_HOURS = 3
function readPicks(config) {
  try {
    const d = JSON.parse(localStorage.getItem(PICKS_KEY) || 'null')
    if (!d || !(Date.now() - d.at < PICKS_HOURS * 3600000) || !Array.isArray(d.guests)) return null
    const ok = new Map((config.services ?? []).map(s => [s.id, s]))
    const techIds = new Set((config.techs ?? []).map(t => t.id))
    const guests = d.guests.map(g => {
      const items = (g.items ?? []).filter(it => ok.has(it.mainId)).map(it => ({ mainId: it.mainId, addonIds: (it.addonIds ?? []).filter(a => ok.has(a)) }))
      const keep = new Set(items.map(it => it.mainId))
      const techs = Object.fromEntries(Object.entries(g.techs ?? {}).filter(([k, v]) => keep.has(k) && techIds.has(v)))
      return { name: typeof g.name === 'string' ? g.name : '', items, techs }
    })
    if (!guests.length || !guests.some(g => g.items.length)) return null
    return { guests, selfIn: d.selfIn !== false, soloTechId: techIds.has(d.soloTechId) ? d.soloTechId : null }
  } catch { return null }
}

export default function BookingPage() {
  const [draft] = useState(readDraft)
  const picksReady = useRef(false) // false until the saved picks have been looked at (so an empty cart never overwrites them)
  const [restoredNote, setRestoredNote] = useState(false)
  useEffect(() => { try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ } }, [])
  const [config, setConfig] = useState(null)
  // Online promo from an emailed link (/book?promo=<token>): kept for this tab so Google sign-in and reloads don't lose it
  const [promo, setPromo] = useState(null) // { token, info } | null
  // The token is known straight away (link or this tab's memory), so a time picked or restored before the offer has loaded (e.g. back from Google sign-in) is still priced with it
  const [promoRaw] = useState(() => { try { return new URLSearchParams(window.location.search).get('promo') || sessionStorage.getItem('book_promo_v1') || '' } catch { return '' } })
  useEffect(() => {
    const t = promoRaw
    if (!t) return
    sessionStorage.setItem('book_promo_v1', t)
    bookingApi('promo-info', { token: t }).then(r => setPromo({ token: t, info: r })).catch(() => setPromo({ token: t, info: { valid: false } }))
  }, [promoRaw])
  const promoToken = promo?.info?.valid ? promo.token : undefined
  const [loadError, setLoadError] = useState('')
  const [step, setStep] = useState(() => (draft?.slot ? 'details' : draft ? 'time' : 'services'))
  const [guests, setGuests] = useState(() => draft?.guests ?? [newGuest()])
  const [selfIn, setSelfIn] = useState(() => draft?.selfIn ?? true) // false = the booker removed "Myself" and books only for guests
  const [emptyError, setEmptyError] = useState(false) // Continue pressed while someone has no services
  const [activeGuest, setActiveGuest] = useState(0)
  const [category, setCategory] = useState(null)
  // The service preview window: picture, description and add-ons for one main,
  // for the active guest. Nothing is added to the cart until "Continue".
  const [preview, setPreview] = useState(null) // { mainId, draftAddonIds, isNew } | null
  // Solo booking only: one requested tech (or null = Any) for the whole visit,
  // chosen on the merged time step instead of a separate Professionals step.
  const [soloTechId, setSoloTechId] = useState(() => draft?.soloTechId ?? null)
  const [welcomeOpen, setWelcomeOpen] = useState(false) // long salon welcome text, folded on phones
  const [stickyRef, stuck] = useStuck() // category bar: see-through until it sticks under the header
  const [slot, setSlot] = useState(() => draft?.slot ?? null)
  const [slotRefresh, setSlotRefresh] = useState(0)
  const [visitOpen, setVisitOpen] = useState(false) // time step: price breakdown of the visit card
  const [timeError, setTimeError] = useState('')
  const [maxStay, setMaxStay] = useState(() => draft?.maxStay ?? 0) // 0 = group starts together
  const [plan, setPlan] = useState(null) // { date, start, data } exact schedule for the chosen slot
  const [planError, setPlanError] = useState('')
  const planReq = useRef(0)
  const [customer, setCustomer] = useState(() => ({ firstName: '', lastName: '', phone: '', email: '', ...loadSavedContact(), notes: '', website: '' }))
  const [remembered, setRemembered] = useState(() => Boolean(loadSavedContact()))
  const [referrerPhone, setReferrerPhone] = useState('') // "Referred by a friend?" (new clients; checked on the server)
  const [referralNoted, setReferralNoted] = useState(false)
  const [marketingOptIn, setMarketingOptIn] = useState(false) // "Email me news and offers" (unticked by default, CASL)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [result, setResult] = useState(null)
  const [emailed, setEmailed] = useState(false) // a confirmation email went out (book response)
  const [hasAcct, setHasAcct] = useState(false) // this client already has an online account (book response)
  const [mismatch, setMismatch] = useState(false) // matched an existing client whose email on file differs: no account offer
  const [accountOffer, setAccountOffer] = useState(null) // { token, email } → "create an account" after booking
  // Signed-in client (client account): their details fill the form and the last step becomes "Review & confirm".
  const [account, setAccount] = useState(null) // { profile, loyalty }
  const [editDetails, setEditDetails] = useState(false)
  const [forOther, setForOther] = useState(false) // signed in but booking for someone else: their own name / phone / email go on the booking
  useEffect(() => {
    const s = getSession()
    if (!s) return
    let alive = true
    bookingApi('account-me', { session: s })
      .then(res => {
        if (!alive || !res?.profile) return
        const p = res.profile
        setAccount({ profile: p, loyalty: res.loyalty ?? null })
        setCustomer(c => ({ ...c, firstName: p.firstName || c.firstName, lastName: p.lastName || c.lastName, phone: p.phone || c.phone, email: p.email || c.email }))
      })
      .catch(err => { if (err.code === 'SIGNED_OUT') clearSession() })
    return () => { alive = false }
  }, [])
  // Signed in but the visit is for another person: their own details go on it and it is matched to THEIR client record
  function bookForSomeoneElse() {
    setForOther(true); setEditDetails(true)
    setCustomer(c => ({ ...c, firstName: '', lastName: '', phone: '', email: '' }))
  }
  function bookForMyself() {
    const p = account?.profile
    setForOther(false); setEditDetails(false)
    if (p) setCustomer(c => ({ ...c, firstName: p.firstName || '', lastName: p.lastName || '', phone: p.phone || '', email: p.email || '' }))
  }
  function signOutHere() {
    const s = getSession()
    clearSession()
    if (s) bookingApi('account-logout', { session: s }).catch(() => {})
    forgetContact()
    setAccount(null); setEditDetails(false); setForOther(false); setRemembered(false)
    setCustomer(c => ({ ...c, firstName: '', lastName: '', phone: '', email: '' }))
  }

  // "Book again" / "Book with <tech>" links from My Appointments (utils/rebook.mjs): applied once.
  const linkApplied = useRef(false)
  const [pendingSlot, setPendingSlot] = useState(null)
  function applyLink(c) {
    if (linkApplied.current || draft) return
    linkApplied.current = true
    const link = parseRebook(window.location.search, c.services, c.techs)
    if (!link) {
      const saved = readPicks(c)
      if (saved) { setGuests(saved.guests); setSelfIn(saved.selfIn); setSoloTechId(saved.soloTechId); setRestoredNote(true) }
      return
    }
    setSoloTechId(link.techId)
    if (!link.items.length) return
    setGuests([{ ...newGuest(), items: link.items }])
    setStep('time')
    if (link.slot) setPendingSlot(link.slot)
  }

  function loadConfig() {
    bookingApi('config')
      .then(c => { setConfig(c); setLoadError(''); applyLink(c); picksReady.current = true })
      .catch(err => setLoadError(err.message))
  }
  useEffect(loadConfig, []) // eslint-disable-line react-hooks/exhaustive-deps -- load once on open

  useEffect(() => { window.scrollTo(0, 0) }, [step])

  const services = useMemo(() => config?.services ?? [], [config])
  const serviceMap = useMemo(() => new Map(services.map(s => [s.id, s])), [services])
  const techMap = useMemo(() => new Map((config?.techs ?? []).map(t => [t.id, t])), [config])
  // Only main services appear in the menu; add-ons show attached to their main.
  // An add-on category marked "also bookable on its own" is in both (isMain).
  const mains = useMemo(() => services.filter(s => s.isMain ?? !s.isAddon), [services])
  const categories = useMemo(() => [...new Set(mains.map(s => s.category))], [mains])
  const currentCategory = category ?? categories[0]

  const allIds = g => guestServiceIds(g)
  const total = guests.reduce((s, g) => s + allIds(g).reduce((x, id) => x + (serviceMap.get(id)?.price ?? 0), 0), 0)
  const serviceCount = guests.reduce((s, g) => s + allIds(g).length, 0)
  const priceVaries = guests.some(g => allIds(g).some(id => !(serviceMap.get(id)?.price > 0)))
  const allGuestsHaveServices = guests.every(g => g.items.length > 0)

  // Solo only: techs qualified for every one of the guest's main services (add-ons
  // don't need their own qualification — they ride on their main's tech). This
  // caps which named techs can even be offered on the merged time step.
  const soloTechIds = useMemo(() => {
    if (guests.length !== 1) return []
    const mainIds = guests[0].items.map(it => it.mainId)
    if (!mainIds.length) return []
    return (config?.techs ?? []).filter(t => mainIds.every(id => t.serviceIds.includes(id))).map(t => t.id)
  }, [guests, config])
  // Favourites first, same ordering as the group Professionals step.
  const soloTechOptions = useMemo(() => {
    const favs = getSession() ? loadFavouriteTechs() : []
    return (config?.techs ?? []).filter(t => soloTechIds.includes(t.id))
      .sort((a, b) => (favs.includes(b.id) ? 1 : 0) - (favs.includes(a.id) ? 1 : 0))
  }, [config, soloTechIds])
  // Falls back to "Any" if the chosen tech no longer qualifies (e.g. the guest
  // went back and added a service that tech can't do).
  const effectiveSoloTechId = soloTechIds.includes(soloTechId) ? soloTechId : null

  // Each item becomes a main line immediately followed by its add-on lines, all on the main's tech.
  const guestLabel = i => (selfIn && i === 0 ? 'Myself' : `Guest ${i + 1}`)
  const payloadGuests = guests.map((g, i) => ({
    name: !selfIn && !g.name.trim() ? `Guest ${i + 1}` : g.name,
    lines: g.items.flatMap(it => {
      const techId = guests.length === 1 ? effectiveSoloTechId : (g.techs[it.mainId] ?? null)
      return [{ serviceId: it.mainId, techId, asAddon: false }, ...it.addonIds.map(aid => ({ serviceId: aid, techId, asAddon: true }))]
    }),
  }))
  const stay = guests.length > 1 ? maxStay : 0

  // Same professional requested for more than one person → they can't all start together.
  const sharedTech = useMemo(() => findSharedTech(guests), [guests])

  const planReady = Boolean(slot && plan && plan.date === slot.date && plan.start === slot.start)
  const planData = planReady ? plan.data : null
  const staggered = Boolean(planData && planData.guests.some(g => g.services[0]?.start !== planData.start))

  // Back from Google: ask the server for the exact schedule of the time they had chosen
  useEffect(() => { if (draft?.slot) queueMicrotask(() => selectSlot(draft.slot)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A time picked on My Appointments ("Vina's next openings"): check it once the services are in place
  useEffect(() => {
    if (!pendingSlot || !config) return
    queueMicrotask(() => { setPendingSlot(null); selectSlot(pendingSlot) })
  }, [pendingSlot, config]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!picksReady.current) return
    try {
      if (result || step === 'done' || serviceCount === 0) localStorage.removeItem(PICKS_KEY)
      else localStorage.setItem(PICKS_KEY, JSON.stringify({ at: Date.now(), guests, selfIn, soloTechId: effectiveSoloTechId }))
    } catch { /* ignore */ }
  }, [guests, selfIn, effectiveSoloTechId, serviceCount, result, step])

  function saveDraft() {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), guests, selfIn, soloTechId: effectiveSoloTechId, maxStay, slot })) } catch { /* ignore */ }
  }

  async function selectSlot(s) {
    setSlot(s)
    setTimeError('')
    setPlanError('')
    const req = ++planReq.current
    try {
      const res = await bookingApi('plan', { guests: payloadGuests, date: s.date, start: s.start, maxStay: stay, promoToken: promoRaw || undefined })
      if (req === planReq.current) setPlan({ date: s.date, start: s.start, data: res.plan })
    } catch (err) {
      if (req !== planReq.current) return
      if (err.code === 'TAKEN') {
        setTimeError(err.message)
        setSlot(null)
        setStep(st => (st === 'details' ? 'time' : st))
        setSlotRefresh(k => k + 1)
      } else {
        setPlanError(err.message)
      }
    }
  }

  function changeStay(m) {
    setMaxStay(m)
    setSlot(null)
    setTimeError('')
    setSlotRefresh(k => k + 1)
  }

  function goToTime() {
    setTimeError('')
    if (guests.length > 1 && sharedTech && maxStay === 0) setMaxStay(DEFAULT_STAY)
    setStep('time')
  }

  // Solo only — a second guest uses the full per-service Professionals step instead.
  function chooseSoloTech(techId) {
    setSoloTechId(techId)
    setSlot(null)
    setTimeError('')
    setSlotRefresh(k => k + 1)
  }

  // ── Guest / service editing ──
  const updateActive = fn => setGuests(gs => gs.map((g, i) => (i === activeGuest ? fn(g) : g)))

  // A main is blocked if the guest already picked a different main in the same conflict group.
  function blockedGroup(g, main) {
    if (!main.exclusiveGroup) return null
    const clash = g.items.find(it => it.mainId !== main.id && serviceMap.get(it.mainId)?.exclusiveGroup === main.exclusiveGroup)
    return clash ? serviceMap.get(clash.mainId) : null
  }

  // Tap a main anywhere (menu, or already in the cart) → open its preview
  // window. Nothing is added/changed until the window's Continue is pressed.
  function openPreview(main) {
    const g = guests[activeGuest]
    const existing = g.items.find(it => it.mainId === main.id)
    if (!existing && blockedGroup(g, main)) return
    setPreview({ mainId: main.id, draftAddonIds: existing ? [...existing.addonIds] : [], isNew: !existing })
  }

  function closePreview() { setPreview(null) }

  function togglePreviewAddon(addonId) {
    setPreview(p => p && {
      ...p,
      draftAddonIds: p.draftAddonIds.includes(addonId) ? p.draftAddonIds.filter(x => x !== addonId) : [...p.draftAddonIds, addonId],
    })
  }

  // Commit the preview window's picks into the active guest's cart.
  function confirmPreview() {
    if (!preview) return
    setSlot(null)
    updateActive(g => {
      const exists = g.items.some(it => it.mainId === preview.mainId)
      const items = exists
        ? g.items.map(it => (it.mainId === preview.mainId ? { ...it, addonIds: preview.draftAddonIds } : it))
        : [...g.items, { mainId: preview.mainId, addonIds: preview.draftAddonIds }]
      return { ...g, items }
    })
    setPreview(null)
  }

  function removeItem(mainId) {
    setSlot(null)
    updateActive(g => {
      const techs = { ...g.techs }; delete techs[mainId]
      return { ...g, items: g.items.filter(it => it.mainId !== mainId), techs }
    })
    if (preview?.mainId === mainId) setPreview(null)
  }

  function addGuest() {
    setGuests(gs => [...gs, newGuest()])
    setActiveGuest(guests.length)
    setPreview(null)
    setSlot(null)
    setSoloTechId(null) // moving to the group flow — per-service tech choice takes over
  }

  function addSelf() {
    setGuests(gs => [newGuest(), ...gs])
    setSelfIn(true)
    setActiveGuest(0)
    setPreview(null)
    setSlot(null)
    setSoloTechId(null)
  }

  function removeGuest(i) {
    if (selfIn && i === 0) setSelfIn(false) // "Myself" removed: the booking is only for the guests
    setGuests(gs => gs.filter((_, idx) => idx !== i))
    setActiveGuest(0)
    setPreview(null)
    setSlot(null)
    setSoloTechId(null)
  }

  // Group: one tech per guest's service, chosen on the time step; the times reload at once.
  function setTech(gi, mainId, techId) {
    const next = guests.map((g, i) => (i === gi ? { ...g, techs: { ...g.techs, [mainId]: techId } } : g))
    setGuests(next)
    // Same person for two guests can't start together → switch on "take turns" (once).
    if (maxStay === 0 && findSharedTech(next) && !findSharedTech(guests)) setMaxStay(DEFAULT_STAY)
    setSlot(null)
    setTimeError('')
    setSlotRefresh(k => k + 1)
  }

  const activeSteps = STEPS

  function back() {
    const i = activeSteps.indexOf(step)
    if (i > 0) setStep(activeSteps[i - 1])
  }

  // Tapping a step in the progress bar: back to any earlier step, forward only once what it needs is chosen
  // (services before the time step, a confirmed time before Review & confirm).
  function canGoTo(target) {
    if (target === step || step === 'done') return false
    if (target === 'services') return true
    if (target === 'time') return allGuestsHaveServices
    if (target === 'details') return allGuestsHaveServices && planReady
    return false
  }
  function goToStep(target) {
    if (!canGoTo(target)) return
    if (target === 'time') goToTime()
    else setStep(target)
  }

  // ── Submit ──
  async function submit(e) {
    e.preventDefault()
    setSubmitError('')
    setSubmitting(true)
    try {
      const res = await bookingApi('book', {
        guests: payloadGuests, date: slot.date, start: slot.start, maxStay: stay,
        customer: { ...customer, phone: customer.phone }, website: customer.website,
        marketingOptIn, promoToken, ...(referrerPhone ? { referrerPhone } : {}),
        // Signed in: the visit goes to their own client record, unless they book for someone else (button, or "Myself" removed)
        ...(account && getSession() ? { session: getSession(), forSomeoneElse: forOther || !selfIn } : {}),
      })
      sessionStorage.removeItem('book_promo_v1')
      saveContact(customer)
      setRemembered(true)
      setResult(res.summary)
      setEmailed(!!res.emailed)
      setReferralNoted(!!res.referralNoted)
      setHasAcct(!!res.hasAccount)
      // Conversion tracking: only now that the server has saved the booking
      pushBookingComplete(res.summary, config.tracking?.currency)
      setAccountOffer(res.hasAccount || res.canClaim === false || getSession() ? null : { token: res.token, code: res.summary.code, email: res.email })
      setMismatch(res.canClaim === false && !res.hasAccount)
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
    setGuests([newGuest()]); setActiveGuest(0); setSlot(null); setResult(null); setMaxStay(0); setPreview(null); setSoloTechId(null); setRestoredNote(false)
    setCustomer(c => ({ ...c, notes: '' })); setReferrerPhone(''); setReferralNoted(false)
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
      <BookShell salonName={config.salonName} brand={config.brand} gtmId={config.tracking?.gtmId} title="Book online">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
          <CalendarCheck className="mx-auto text-pink-500 mb-3" size={36} />
          <p className="font-semibold text-gray-900">Online booking isn't available right now</p>
          <p className="text-sm text-gray-500 mt-1">Please call the salon to book your appointment{config.phone ? ':' : '.'}</p>
          {config.phone && <a href={`tel:${config.phone.replace(/[^\d+]/g, '')}`} className="inline-block mt-2 text-lg font-semibold text-pink-700">{config.phone.replace(/^1 /, '')}</a>}
        </div>
      </BookShell>
    )
  }

  // ── Footer per step ──
  let footer = null
  if (step === 'services') {
    footer = (
      <FooterBar
        left={serviceCount ? <><span className="font-bold text-gray-900">{totalText(total, priceVaries)}</span><span className="text-xs text-gray-500 block">{serviceCount} service{serviceCount === 1 ? '' : 's'}{guests.length > 1 ? ` · ${guests.length} people` : ''}</span></> : <span className="text-sm text-gray-500">Choose a service</span>}
        disabled={serviceCount === 0 && guests.length === 1}
        error={emptyError && !allGuestsHaveServices ? 'Please add services for everyone or remove all other guests' : ''}
        onClick={() => { if (!allGuestsHaveServices) { setEmptyError(true); return } setEmptyError(false); goToTime() }}
        label="Continue"
      />
    )
  } else if (step === 'time') {
    footer = (
      <FooterBar
        left={slot ? <><span className="font-bold text-gray-900">{formatMinutes(slot.start)}</span><span className="text-xs text-gray-500 block">{formatDateLabel(slot.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span></> : <span className="text-sm text-gray-500">Choose a time</span>}
        disabled={!planReady}
        onClick={() => setStep('details')}
        label={staggered ? 'Yes, this works' : 'Continue'}
      />
    )
  }

  return (
    <BookShell salonName={config.salonName} brand={config.brand} gtmId={config.tracking?.gtmId} title={step === 'done' ? TITLES.done : 'Book online'} googleEnabled={config.googleEnabled} onBack={step !== 'services' && step !== 'done' ? back : null} footer={footer}>
      {step !== 'done' && <Progress step={step} steps={activeSteps} canGoTo={canGoTo} onGo={goToStep} />}

      {/* ── 1. Services ── */}
      {step === 'services' && (
        <div>
          {promo && (
            <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${promo.info?.valid ? 'border-green-200 bg-green-50 text-green-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              {promo.info?.valid ? (
                <>
                  <p className="font-semibold">Your offer: {promo.info.promo.name}</p>
                  <p>{promoLabel(promo.info.promo)}. Applied automatically when you book online, using the name and email we sent it to.</p>
                </>
              ) : (
                <p>{promo.info?.reason === 'used' ? 'This offer has already been used.' : promo.info?.reason === 'expired' ? 'This offer has expired.' : 'This offer is no longer available.'} You can still book as usual.</p>
              )}
            </div>
          )}
          {restoredNote && serviceCount > 0 && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-pink-200 bg-pink-50 px-4 py-3 text-sm text-pink-900">
              <span>We kept your choices from earlier.</span>
              <button type="button" onClick={startOver} className="shrink-0 font-semibold underline">Start over</button>
            </div>
          )}
          {/* Greeting: the salon's own headline/welcome (Admin → Branding), else a friendly default */}
          <div className="mb-5">
            <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900 leading-tight break-words">
              {config.brand?.headline ? <AccentText text={config.brand.headline} /> : remembered && customer.firstName ? `Welcome back, ${customer.firstName}` : 'Book your visit'}
            </h1>
            {/* On a phone the services must show on the first screen: long welcome text folds to 2 lines */}
            <p className={`text-[15px] text-gray-500 mt-1 whitespace-pre-line break-words ${welcomeOpen ? '' : 'line-clamp-2'}`}>
              {config.brand?.welcome || (remembered && customer.firstName ? 'What are we booking today?' : 'Choose your services, then pick a time that suits you.')}
            </p>
            {(config.brand?.welcome ?? '').length > 90 && (
              <button type="button" onClick={() => setWelcomeOpen(o => !o)} className="text-sm font-semibold text-pink-700 py-1">{welcomeOpen ? 'Less' : 'More'}</button>
            )}
          </div>

          {config.maxGroup > 1 && (
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">Who is this for?</p>
          )}
          {config.maxGroup > 1 && (
            <ScrollRow className="-mx-4 mb-3" innerClassName="gap-2 px-4 py-0.5">
              {guests.map((g, i) => (
                <div key={i} className={`flex items-center shrink-0 rounded-full border text-sm font-medium ${i === activeGuest ? 'bg-pink-700 border-pink-700 text-white' : 'bg-pink-50/60 border-pink-200 text-gray-800 hover:border-pink-400'}`}>
                  <button type="button" onClick={() => { setActiveGuest(i); setPreview(null) }} className="pl-3 pr-2 py-1.5">
                    {guestLabel(i)}
                    {g.items.length > 0 && <span className="opacity-70"> · {guestServiceIds(g).length}</span>}
                  </button>
                  {guests.length > 1
                    ? <button type="button" onClick={() => removeGuest(i)} className="pr-2 opacity-70 hover:opacity-100" aria-label={selfIn && i === 0 ? 'Remove myself' : 'Remove guest'}><X size={14} /></button>
                    : <span className="pr-1" />}
                </div>
              ))}
              {!selfIn && guests.length < config.maxGroup && (
                <button type="button" onClick={addSelf} className="flex items-center gap-1 shrink-0 rounded-full border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:border-pink-400 hover:text-pink-600">
                  <UserPlus size={14} /> Add myself
                </button>
              )}
              {guests.length < config.maxGroup && (
                <button type="button" onClick={addGuest} className="flex items-center gap-1 shrink-0 rounded-full border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-600 hover:border-pink-400 hover:text-pink-600">
                  <UserPlus size={14} /> Add guest
                </button>
              )}
            </ScrollRow>
          )}
          {guests.length > 1 && (
            <p className="text-xs text-gray-500 mb-3">Choosing for <strong>{selfIn && activeGuest === 0 ? 'yourself' : `guest ${activeGuest + 1}`}</strong>. You can choose to start together or take turns when you pick a time.</p>
          )}

          {(() => {
            const g = guests[activeGuest]
            return (
              <div className={config.maxGroup > 1 ? 'mt-6' : ''}>
                {guests.length === 1 && soloTechId && techMap.get(soloTechId) && (
                  <div className="flex items-center gap-3 bg-pink-50 rounded-2xl px-3 py-2.5 mb-4">
                    <TechAvatar name={techMap.get(soloTechId).name} photoUrl={techMap.get(soloTechId).photoUrl} color={techMap.get(soloTechId).color} size="w-9 h-9" />
                    <p className="flex-1 min-w-0 text-sm text-gray-800">Booking with <strong>{techMap.get(soloTechId).name}</strong>. Choose your services.</p>
                    <button type="button" onClick={() => setSoloTechId(null)} className="text-xs font-semibold text-pink-700 hover:underline shrink-0">Anyone</button>
                  </div>
                )}
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">{config.maxGroup > 1 ? (selfIn && activeGuest === 0 ? 'Services for yourself' : `Services for guest ${activeGuest + 1}`) : 'Services'}</p>
                {g.items.length > 0 && (
                  <div className="bg-white rounded-2xl border border-gray-200 px-5 pt-4 pb-1 mb-5">
                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-100">
                      <p className="font-semibold text-gray-900">{guests.length > 1 ? (selfIn && activeGuest === 0 ? 'Your visit' : `Guest ${activeGuest + 1}'s visit`) : 'Your visit'}</p>
                      <span className="text-sm font-semibold text-gray-900">
                        {totalText(guestServiceIds(g).reduce((x, id) => x + (serviceMap.get(id)?.price ?? 0), 0), guestServiceIds(g).some(id => !(serviceMap.get(id)?.price > 0)))}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-100">
                      {g.items.map(it => {
                        const m = serviceMap.get(it.mainId)
                        if (!m) return null
                        return (
                          <div key={it.mainId} className="py-3 flex items-center gap-3">
                            <button type="button" onClick={() => openPreview(m)} className="flex-1 min-w-0 text-left">
                              <p className="font-medium text-gray-900">{m.name}</p>
                              {it.addonIds.length > 0 && (
                                <p className="text-sm text-gray-500">+ {it.addonIds.map(id => serviceMap.get(id)?.name).filter(Boolean).join(', ')}</p>
                              )}
                              <p className="text-sm text-gray-500">{lengthText([it.mainId, ...it.addonIds], serviceMap)}</p>
                            </button>
                            <button type="button" onClick={() => openPreview(m)} className="shrink-0 min-h-10 rounded-xl border border-pink-200 bg-pink-50/60 px-3.5 text-sm font-semibold text-pink-700 hover:border-pink-400">Edit</button>
                            <button type="button" onClick={() => removeItem(m.id)} className="w-10 h-10 -mr-2 flex items-center justify-center text-gray-400 hover:text-red-500 shrink-0" aria-label="Remove">
                              <X size={18} />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div ref={stickyRef} data-stuck={stuck ? '' : undefined} className="book-sticky pb-3 mb-3 -mx-4 sticky top-14 z-10 pt-1">
                  <ScrollRow innerClassName="gap-2 px-4 py-0.5">
                    {categories.map(c => (
                      <button key={c} type="button" onClick={() => setCategory(c)}
                        className={`shrink-0 rounded-full px-4 py-1.5 min-h-10 text-sm font-medium border ${c === currentCategory ? 'bg-pink-600 border-pink-600 text-white' : 'bg-pink-50/60 border-pink-200 text-gray-800 hover:border-pink-400'}`}>
                        {c}
                      </button>
                    ))}
                  </ScrollRow>
                </div>

                <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
                  {mains.filter(s => s.category === currentCategory).map(s => {
                    const on = g.items.some(it => it.mainId === s.id)
                    const blockedBy = !on ? blockedGroup(g, s) : null
                    return (
                      <button key={s.id} type="button" disabled={!!blockedBy} onClick={() => openPreview(s)} aria-pressed={on}
                        className={`w-full text-left px-5 py-4 flex items-center gap-3 transition-colors ${on ? 'bg-pink-50/70' : blockedBy ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-50'}`}>
                        {s.imageUrl && (
                          <img src={s.imageUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0 border border-gray-100" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-gray-900 leading-snug">{s.name}</p>
                          <p className="text-[13px] text-gray-500 leading-snug">
                            {formatDuration(s.duration)} · <span className="font-medium text-gray-800">{priceText(s.price)}</span>
                            {s.addonIds?.length > 0 && <span className="text-gray-400"> · + add-ons</span>}
                          </p>
                          {blockedBy
                            ? <p className="text-[12px] text-amber-600 leading-snug mt-0.5">Can't combine with {blockedBy.name} for one person</p>
                            : s.description && <p className={`text-[12px] text-gray-500 leading-snug mt-0.5 whitespace-pre-line ${on ? '' : 'line-clamp-2'}`}>{s.description}</p>}
                        </div>
                        <span className={`shrink-0 flex items-center gap-1 rounded-xl border px-3 py-2 text-sm font-semibold ${on ? 'bg-pink-700 border-pink-700 text-white' : 'border-pink-200 bg-pink-50/60 text-pink-700'}`}>
                          {on ? <><Check size={14} /> Added</> : <><Plus size={14} /> Add</>}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* ── Service preview window: picture, description, add-ons — nothing is
           added to the cart until "Continue". ── */}
      {preview && (
        <ServicePreviewModal
          main={serviceMap.get(preview.mainId)}
          preview={preview}
          serviceMap={serviceMap}
          onToggleAddon={togglePreviewAddon}
          onCancel={closePreview}
          onConfirm={confirmPreview}
          onRemove={() => removeItem(preview.mainId)}
        />
      )}

      {/* ── 3. Time ── */}
      {step === 'time' && (
        <div className="flex flex-col gap-4">
          {guests.length === 1 && guests[0].items.length > 0 && (() => {
            const taxed = config.taxRate > 0
            const tax = round2(total * config.taxRate)
            const mins = guestServiceIds(guests[0]).reduce((x, id) => x + (serviceMap.get(id)?.duration ?? 30), 0)
            // Kept short so the dates and times show on the first screen of a phone
            return (
              <button type="button" onClick={() => setVisitOpen(o => !o)} aria-expanded={visitOpen}
                className="block w-full text-left rounded-2xl bg-pink-800 text-white px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-pink-100">Your visit · {formatDuration(mins)}</p>
                  <span className="flex items-center gap-0.5 text-xs font-semibold text-pink-100">{visitOpen ? 'Hide' : 'Details'} <ChevronDown size={14} className={`transition-transform ${visitOpen ? 'rotate-180' : ''}`} /></span>
                </div>
                <div className="mt-2 flex flex-col gap-1">
                  {guests[0].items.map(it => {
                    const m = serviceMap.get(it.mainId)
                    if (!m) return null
                    const addonNames = it.addonIds.map(id => serviceMap.get(id)?.name).filter(Boolean)
                    const itemPrice = [it.mainId, ...it.addonIds].reduce((x, id) => x + (serviceMap.get(id)?.price ?? 0), 0)
                    return (
                      <div key={it.mainId} className="flex items-start justify-between gap-3">
                        <p className="min-w-0 font-semibold leading-snug">{m.name}{addonNames.length > 0 && <span className="font-normal text-pink-100"> + {addonNames.join(', ')}</span>}
                          {visitOpen && <span className="block text-sm font-normal text-pink-100">{lengthText([it.mainId, ...it.addonIds], serviceMap)}</span>}
                        </p>
                        {visitOpen && <span className="font-semibold whitespace-nowrap">{priceText(itemPrice)}</span>}
                      </div>
                    )
                  })}
                </div>
                {visitOpen && taxed && (
                  <div className="mt-2 pt-2 border-t border-white/20 flex flex-col gap-0.5 text-sm text-pink-100">
                    <div className="flex justify-between"><span>Subtotal</span><span>{totalText(total, priceVaries)}</span></div>
                    <div className="flex justify-between">
                      <span>Tax ({(config.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}%)</span>
                      <span>{priceVaries ? (total > 0 ? `${fmt(tax)} + TBD` : 'TBD') : fmt(tax)}</span>
                    </div>
                  </div>
                )}
                <div className="mt-2 pt-2 border-t border-white/20 flex justify-between font-semibold">
                  <span>{taxed ? 'Total' : 'Subtotal'}</span><span>{totalText(taxed ? round2(total + tax) : total, priceVaries)}</span>
                </div>
                {visitOpen && priceVaries && <p className="text-xs text-pink-100 mt-1">TBD prices are set at the salon.</p>}
              </button>
            )
          })()}
          {guests.length > 1 && (
            <GroupTiming count={guests.length} maxStay={maxStay} onChange={changeStay}
              sharedTechName={sharedTech ? techMap.get(sharedTech)?.name : null} />
          )}
          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5">
            {timeError && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-3">{timeError}</p>}
            {stay > 0 && <p className="text-xs text-gray-500 mb-3">Times shown are when your group arrives.</p>}
            <DateTimePicker
              today={config.today}
              lastDate={config.lastDate}
              refreshKey={slotRefresh}
              selected={slot}
              onSelect={selectSlot}
              fetchSlots={(from, days) => bookingApi('availability', { guests: payloadGuests, from, days, maxStay: stay })}
              afterDates={guests.length === 1 ? (
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">Professional</p>
                  <TechChips options={soloTechOptions} chosen={effectiveSoloTechId} onChoose={chooseSoloTech} />
                  {effectiveSoloTechId && <p className="text-xs text-gray-500 mt-2">Choosing a professional shows only their times. Choose <strong>Any</strong> to see every available time.</p>}
                </div>
              ) : (
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">Professionals</p>
                  <div className="flex flex-col divide-y divide-gray-100">
                    {guests.map((g, gi) => g.items.map(it => {
                      const favs = getSession() ? loadFavouriteTechs() : []
                      const options = (config.techs ?? []).filter(t => t.serviceIds.includes(it.mainId))
                        .sort((a, b) => (favs.includes(b.id) ? 1 : 0) - (favs.includes(a.id) ? 1 : 0))
                      const who = selfIn && gi === 0 ? 'You' : (g.name.trim() || `Guest ${gi + 1}`)
                      return (
                        <div key={`${gi}-${it.mainId}`} className="py-2 first:pt-0">
                          <p className="text-xs text-gray-600 mb-1 truncate"><span className="font-semibold text-gray-900">{who}</span> · {serviceMap.get(it.mainId)?.name}</p>
                          <TechChips options={options} chosen={g.techs[it.mainId] ?? null} onChoose={id => setTech(gi, it.mainId, id)} />
                        </div>
                      )
                    }))}
                  </div>
                  {guests.some(g => Object.values(g.techs).some(Boolean)) && (
                    <p className="text-xs text-gray-500 mt-2">Choosing a professional shows only their times. Choose <strong>Any</strong> for more times.</p>
                  )}
                </div>
              )}
            />
          </div>
          {config.waitlist && guests.length === 1 && (
            <WaitlistCard key={payloadGuests[0].lines.map(l => `${l.serviceId}:${l.techId ?? ''}`).join(',')} guests={payloadGuests} customer={customer} today={config.today} lastDate={config.lastDate} minutes={config.waitlistMinutes} />
          )}
          {slot && (
            planData ? <ScheduleBreakdown plan={planData} staggered={staggered} selfIn={selfIn} />
              : planError ? <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{planError}</p>
                : <div className="flex items-center justify-center gap-2 py-4 text-sm text-gray-400"><Loader2 size={16} className="animate-spin" /> Checking schedule…</div>
          )}
        </div>
      )}

      {/* ── 4. Details ── */}
      {step === 'details' && slot && !planData && (
        planError
          ? <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{planError}</p>
          : <div className="py-16 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
      )}
      {step === 'details' && slot && planData && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {account ? (
            <>
              <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900 mb-1">Review &amp; confirm</h1>
              <ReviewCard summary={{
                ...planData,
                guests: planData.guests.map(g => ({ ...g, name: selfIn && g.index === 0 ? 'You' : (guests[g.index]?.name.trim() || `Guest ${g.index + 1}`) })),
              }} selfIn={selfIn} salonName={config.salonName} address={config.address} onChange={() => setStep('time')}
                loyalty={account.loyalty} guestNames={guests.map(g => g.name)}
                onGuestName={(i, v) => setGuests(gs => gs.map((x, idx) => (idx === i ? { ...x, name: v } : x)))} />
            </>
          ) : (<>
          <div className="mb-1">
            <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900">Almost done</h1>
            <p className="text-gray-500 mt-1">Check your visit, then add your details.</p>
          </div>
          <BookingSummary summary={{
            ...planData,
            guests: planData.guests.map(g => ({ ...g, name: selfIn && g.index === 0 ? 'Yourself' : (guests[g.index]?.name.trim() || `Guest ${g.index + 1}`) })),
          }}>
            <p className="text-xs text-gray-400 mt-1">
              Pay at the salon.{priceVaries && ' TBD prices are set at the salon.'}
            </p>
          </BookingSummary>
          </>)}

          {config.googleEnabled && !getSession() && (
            <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-3">
              <div>
                <p className="font-semibold text-gray-900">Sign in with Google</p>
                <p className="text-sm text-gray-600 mt-0.5">Fills in your details, and keeps your appointments in one place so you can change or cancel them easily and see your past visits any time.</p>
              </div>
              <GoogleButton extra={{ back: 'book' }} onClick={saveDraft} />
            </div>
          )}

          {account && (
            <div className="bg-white rounded-3xl border border-gray-200 p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em]">{forOther ? 'Booking for someone else' : 'Booking as'}</p>
                <button type="button" onClick={() => setEditDetails(v => !v)} className="min-h-10 px-1 text-sm font-semibold text-pink-700 hover:underline">
                  {editDetails ? 'Done' : 'Edit'}
                </button>
              </div>
              {editDetails || !customer.firstName || !customer.phone || !customer.email ? (
                <>
                  {forOther && <p className="text-sm text-gray-600">Enter the details of the person this visit is for.</p>}
                  {/* Booking for yourself: your name is fixed (the visit goes to your profile); phone and email are just the contact for this booking */}
                  {(forOther || !selfIn || !customer.firstName) ? (
                  <div className="grid grid-cols-2 gap-3">
                    <input required autoComplete="given-name" placeholder="First name" value={customer.firstName}
                      onChange={e => setCustomer(c => ({ ...c, firstName: nameCase(e.target.value) }))} className={INPUT} />
                    <input required autoComplete="family-name" placeholder="Last name" value={customer.lastName}
                      onChange={e => setCustomer(c => ({ ...c, lastName: nameCase(e.target.value) }))} className={INPUT} />
                  </div>
                  ) : <p className="text-lg font-semibold text-gray-900">{customer.firstName} {customer.lastName}</p>}
                  <PhoneField required placeholder="Mobile number" value={customer.phone}
                    onChange={v => setCustomer(c => ({ ...c, phone: v }))} className={INPUT} />
                  <input required type="email" autoComplete="email" placeholder="Email" value={customer.email}
                    onChange={e => setCustomer(c => ({ ...c, email: emailCase(e.target.value) }))} className={INPUT} />
                </>
              ) : (
                <div className="flex items-center gap-4">
                  <span className="w-14 h-14 rounded-full bg-pink-50 text-pink-700 font-semibold flex items-center justify-center shrink-0">
                    {((customer.firstName[0] ?? '') + (customer.lastName[0] ?? '')).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="text-lg font-semibold text-gray-900 truncate">{customer.firstName} {customer.lastName}</p>
                    <p className="text-sm text-gray-600 break-words">{shortPhone(customer.phone)} · {customer.email}</p>
                  </div>
                </div>
              )}
              <p className="text-sm text-gray-600">
                {forOther
                  ? <button type="button" onClick={bookForMyself} className="font-semibold text-pink-700 underline">Book for myself instead</button>
                  : <>{selfIn && <><button type="button" onClick={bookForSomeoneElse} className="font-semibold text-pink-700 underline">Booking for someone else?</button>{' · '}</>}Not you? <button type="button" onClick={signOutHere} className="font-semibold text-pink-700 underline">Sign out</button></>}
              </p>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-gray-800">Notes for the salon <span className="font-normal text-gray-500">(optional)</span></span>
                <textarea rows={3} placeholder="e.g. allergies, a design you have in mind" value={customer.notes} maxLength={500}
                  onChange={e => setCustomer(c => ({ ...c, notes: e.target.value }))} className={INPUT} />
              </label>
              <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={customer.website}
                onChange={e => setCustomer(c => ({ ...c, website: e.target.value }))}
                className="absolute -left-[9999px] w-px h-px opacity-0" name="website" />
              {config.referral && <ReferralField value={referrerPhone} onChange={setReferrerPhone} />}
              {!account.profile.marketingOptIn && <MarketingCheckbox checked={marketingOptIn} onChange={setMarketingOptIn} salonName={config.salonName} />}
            </div>
          )}

          {!account && <div className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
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
                onChange={e => setCustomer(c => ({ ...c, firstName: nameCase(e.target.value) }))} className={INPUT} />
              <input required autoComplete="family-name" placeholder="Last name" value={customer.lastName}
                onChange={e => setCustomer(c => ({ ...c, lastName: nameCase(e.target.value) }))} className={INPUT} />
            </div>
            <PhoneField required placeholder="Mobile number" value={customer.phone}
              onChange={v => setCustomer(c => ({ ...c, phone: v }))} className={INPUT} />
            <input required type="email" autoComplete="email" placeholder="Email" value={customer.email}
              onChange={e => setCustomer(c => ({ ...c, email: emailCase(e.target.value) }))} className={INPUT} />
            {guests.map((g, i) => (selfIn && i === 0 ? null : (
              <input key={i} placeholder={`Guest ${i + 1} name (optional)`} value={g.name}
                onChange={e => setGuests(gs => gs.map((x, idx) => (idx === i ? { ...x, name: nameCase(e.target.value) } : x)))} className={INPUT} />
            )))}
            <textarea rows={2} placeholder="Notes for the salon (optional)" value={customer.notes} maxLength={500}
              onChange={e => setCustomer(c => ({ ...c, notes: e.target.value }))} className={INPUT} />
            {/* Honeypot: hidden from people, bots fill it in */}
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={customer.website}
              onChange={e => setCustomer(c => ({ ...c, website: e.target.value }))}
              className="absolute -left-[9999px] w-px h-px opacity-0" name="website" />
            {config.referral && <ReferralField value={referrerPhone} onChange={setReferrerPhone} />}
            <MarketingCheckbox checked={marketingOptIn} onChange={setMarketingOptIn} salonName={config.salonName} />
          </div>}

          <p className="text-xs text-gray-500 px-1">
            {config.cutoffHours > 0
              ? `You can cancel or reschedule online up to ${config.cutoffHours} hour${config.cutoffHours === 1 ? '' : 's'} before your appointment using your booking ID.`
              : 'You can cancel or reschedule online any time before your appointment using your booking ID.'}
          </p>

          {submitError && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{submitError}</p>}

          <button type="submit" disabled={submitting}
            className="w-full bg-pink-600 text-white rounded-xl py-3.5 text-base font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
            {submitting && <Loader2 size={18} className="animate-spin" />} Book appointment
          </button>
          <p className="text-xs text-gray-500 text-center px-1 -mt-1">
            By booking, you agree to our{' '}
            <Link to="/book/terms" target="_blank" rel="noopener" className="text-pink-600 hover:underline">Terms of Service</Link> and{' '}
            <Link to="/book/privacy" target="_blank" rel="noopener" className="text-pink-600 hover:underline">Privacy Policy</Link>.
          </p>
        </form>
      )}

      {/* ── 5. Done ── */}
      {step === 'done' && result && referralNoted && (
        <p className="text-sm text-gray-700 bg-white border border-gray-200 rounded-2xl px-4 py-3 mb-3">Thanks, we've noted your referral. Your friend gets their thank-you credit once your first visit is paid and your email is verified, if you're a new client.</p>
      )}
      {step === 'done' && result && !account && (
        <GuestDone selfIn={selfIn} result={result} config={config} offer={accountOffer} emailed={emailed} hasAccount={hasAcct} mismatch={mismatch} optedIn={marketingOptIn} onAnother={startOver} />
      )}
      {step === 'done' && result && account && (
        <div className="flex flex-col gap-4">
          <div>
            <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900">
              {result.status === 'pending' ? 'Request received' : customer.firstName ? `See you soon, ${customer.firstName}!` : "You're booked!"}
            </h1>
            <p className="text-gray-500 mt-1">
              {result.status === 'pending' ? 'The salon will review your booking and confirm it shortly.' : 'We look forward to seeing you.'}
            </p>
          </div>
          <ConfirmationCard result={result} config={config} selfIn={selfIn}
            credits={account.loyalty?.spend > 0 ? creditsFor(result.subtotal, account.loyalty.spend) : 0} />
          {accountOffer && config.googleEnabled && (
            <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-3">
              <div>
                <p className="font-semibold text-gray-900">Save your booking history</p>
                <p className="text-sm text-gray-600 mt-0.5">Create an account to change or cancel your appointments easily, see your past visits, and book faster next time.</p>
              </div>
              <GoogleButton label="Sign up with Google" extra={{ token: accountOffer.token, code: accountOffer.code }} />
              <OrDivider />
              <p className="text-xs text-gray-500 text-center -mt-1">or use a password below</p>
            </div>
          )}
          {accountOffer && (
            <CreateAccountForm token={accountOffer.token} code={accountOffer.code} email={accountOffer.email}
              salonName={config.salonName} hideMarketing={marketingOptIn}
              title="Save your booking history"
              intro="Create an account to change or cancel your appointments easily, see your past visits any time, and book faster next time." />
          )}
          {!accountOffer && getSession() && (
            <Link to="/book/account" className="w-full text-center bg-white border border-pink-200 text-pink-700 rounded-xl py-3 text-sm font-semibold hover:bg-pink-50">
              View my appointments
            </Link>
          )}
          <button onClick={startOver} className="w-full border border-gray-300 bg-white rounded-xl py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50">
            Book another appointment
          </button>
        </div>
      )}
    </BookShell>
  )
}

/** Progress bar: one segment per step, each step's name under its own segment. Reachable steps are buttons. */
function Progress({ step, steps, canGoTo = () => false, onGo }) {
  const idx = steps.indexOf(step)
  const segs = steps.filter(s => s !== 'done')
  return (
    <ol className="flex gap-1.5 mb-5" aria-label="Booking steps">
      {segs.map((s, i) => {
        const body = (
          <>
            <div className={`h-1 rounded-full ${i <= idx ? 'bg-pink-600' : 'bg-gray-200'}`} />
            <p className={`mt-1.5 text-[11px] sm:text-xs leading-tight ${i === idx ? 'font-semibold text-gray-900' : i < idx ? 'text-pink-600' : canGoTo(s) ? 'text-gray-600' : 'text-gray-400'}`}>
              {TITLES[s]}
            </p>
          </>
        )
        return (
          <li key={s} className="flex-1 min-w-0" aria-current={i === idx ? 'step' : undefined}>
            {canGoTo(s) ? (
              // pb/-mb make the tap target taller without moving the layout
              <button type="button" onClick={() => onGo(s)} className="block w-full text-left pb-2 -mb-2 hover:[&_p]:underline">{body}</button>
            ) : body}
          </li>
        )
      })}
    </ol>
  )
}

function FooterBar({ left, onClick, disabled, label, error = '' }) {
  return (
    <div className="flex flex-col gap-2">
      {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">{left}</div>
        <button type="button" onClick={onClick} disabled={disabled}
          className="bg-pink-600 text-white rounded-xl px-8 py-3 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
          {label}
        </button>
      </div>
    </div>
  )
}

function GroupTiming({ count, maxStay, onChange, sharedTechName }) {
  const turns = maxStay > 0
  const option = (active, onClick, Icon, title, sub) => (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`flex-1 text-left rounded-xl border p-3 transition-colors ${active ? 'border-pink-500 ring-1 ring-pink-500 bg-pink-50' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
      <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Icon size={15} className="text-pink-600" /> {title}</span>
      <span className="block text-xs text-gray-500 mt-0.5 leading-snug">{sub}</span>
    </button>
  )
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-5">
      <p className="font-semibold text-gray-900 mb-0.5">How should your group of {count} be scheduled?</p>
      <p className="text-xs text-gray-500 mb-3">Taking turns finds more times, especially if you want the same professional.</p>
      <div className="flex gap-2">
        {option(!turns, () => onChange(0), Users, 'Start together', "We'll try to get everyone starting at the same time — if that's not possible on a day, we'll show the closest option.")}
        {option(turns, () => onChange(turns ? maxStay : DEFAULT_STAY), ArrowDownUp, 'Take turns', 'Back to back if needed. You may wait for each other.')}
      </div>
      {turns && (
        <label className="flex items-center justify-between gap-3 mt-3 text-sm text-gray-700">
          <span>We can stay up to</span>
          <select value={maxStay} onChange={e => onChange(Number(e.target.value))}
            className="border border-gray-300 rounded-xl px-3 py-2 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500">
            {STAY_OPTIONS.map(m => <option key={m} value={m}>{m / 60} hours in total</option>)}
          </select>
        </label>
      )}
      {!turns && sharedTechName && (
        <p className="flex gap-2 text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2 mt-3">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          More than one person chose {sharedTechName}, who can only do one at a time — we'll find you the closest times, one after the other.
        </p>
      )}
    </div>
  )
}

/**
 * [ref, stuck]: true while a `position: sticky` element is pinned under the
 * header (it then gets a frosted background so the services scrolling under it
 * stay readable); false while it sits in its normal place (fully see-through).
 */
function useStuck() {
  const ref = useRef(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const top = parseFloat(getComputedStyle(el).top) || 0
      setStuck(el.getBoundingClientRect().top <= top + 0.5 && window.scrollY > 0)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check) }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    onScroll()
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame) }
  }, [])
  return [ref, stuck]
}

/** One professional doing every service, each starting as the last ends (no gaps). */
function oneStretch(services) {
  return services.length > 1 && services.every((s, i) => s.tech === services[0].tech && (i === 0 || s.start === services[i - 1].end))
}

/** Exact times for every person, shown before the client confirms. */
function ScheduleBreakdown({ plan, staggered, selfIn = true }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
        <div>
          <p className="font-semibold text-gray-900">Your schedule</p>
          <p className="text-sm text-gray-600">
            {formatDateLabel(plan.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatMinutes(plan.start)} – {formatMinutes(plan.end)}
          </p>
        </div>
        <span className="text-xs font-medium text-gray-600 bg-gray-100 rounded-full px-2.5 py-1 whitespace-nowrap">
          {formatDuration(plan.end - plan.start)} visit
        </span>
      </div>
      {plan.guests.map(g => (
        <div key={g.index} className="pt-3">
          {plan.guests.length > 1 && (
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
              {selfIn && g.index === 0 ? 'Yourself' : `Guest ${g.index + 1}`}
              {staggered && <span className="normal-case font-normal"> · starts {formatMinutes(g.services[0].start)}</span>}
            </p>
          )}
          {oneStretch(g.services) ? (
            // Same professional, back to back: one time range, services listed under it
            <div className="flex gap-3 py-1 text-sm">
              <span className="w-[8.5rem] shrink-0 text-gray-900 font-medium tabular-nums">
                {formatMinutes(g.services[0].start)} – {formatMinutes(g.services.at(-1).end)}
              </span>
              <div className="min-w-0 text-gray-800">
                {g.services.map((s, i) => <p key={i} className={i ? 'mt-1' : ''}>{s.name}</p>)}
                <p className="text-gray-400 mt-1">with {g.services[0].tech}</p>
              </div>
            </div>
          ) : g.services.map((s, i) => (
            <div key={i} className="flex gap-3 py-1 text-sm">
              <span className="w-[8.5rem] shrink-0 text-gray-900 font-medium tabular-nums">{formatMinutes(s.start)} – {formatMinutes(s.end)}</span>
              <span className="text-gray-800 min-w-0">{s.name}<span className="text-gray-400"> · {s.tech}</span></span>
            </div>
          ))}
        </div>
      ))}
      {staggered && (
        <p className="flex gap-2 text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2 mt-3">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          Not everyone starts at the same time. Please check this schedule works for your group before continuing.
        </p>
      )}
    </div>
  )
}

/** One row of tech chips: "Any" + each tech (scrolls sideways, stays one line tall). */
function TechChips({ options, chosen, onChoose }) {
  return (
    <ScrollRow innerClassName="gap-2 py-0.5">
      <button type="button" onClick={() => onChoose(null)} aria-pressed={chosen === null}
        className={`shrink-0 flex items-center gap-1.5 rounded-full px-3.5 py-1 min-h-10 text-sm font-medium border ${chosen === null ? 'bg-pink-700 border-pink-700 text-white' : 'bg-pink-50/60 border-pink-200 text-gray-800 hover:border-pink-400'}`}>
        <Sparkles size={13} /> Any
      </button>
      {options.map(t => (
        <button key={t.id} type="button" onClick={() => onChoose(t.id)} aria-pressed={chosen === t.id}
          className={`shrink-0 flex items-center gap-1.5 rounded-full ${t.photoUrl ? 'pl-1' : 'pl-3'} pr-3.5 py-1 min-h-10 text-sm font-medium border ${chosen === t.id ? 'bg-pink-600 border-pink-600 text-white' : 'bg-pink-50/60 border-pink-200 text-gray-800 hover:border-pink-400'}`}>
          {t.photoUrl && <TechAvatar name={t.name} photoUrl={t.photoUrl} size="w-7 h-7" />}
          {t.name}
        </button>
      ))}
    </ScrollRow>
  )
}

/** The professional asked for by more than one guest (they can't all start together), or null. */
function findSharedTech(guests) {
  const seen = new Map()
  for (const [gi, g] of guests.entries()) {
    for (const id of new Set(Object.values(g.techs).filter(Boolean))) {
      if (seen.has(id) && seen.get(id) !== gi) return id
      seen.set(id, gi)
    }
  }
  return null
}

/**
 * Picture, description and add-ons for one main. Nothing is added to (or
 * changed in) the cart until Continue — Cancel/backdrop/X discards any
 * add-on changes made here.
 */
function ServicePreviewModal({ main, preview, serviceMap, onToggleAddon, onCancel, onConfirm, onRemove }) {
  if (!main) return null
  const addonList = (main.addonIds ?? []).map(id => serviceMap.get(id)).filter(Boolean)
  const n = preview.draftAddonIds.length
  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center" onClick={onCancel}>
      <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl max-h-[85dvh] sm:max-h-[calc(100dvh-11rem)] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between">
          <p className="font-semibold text-gray-900 truncate pr-2">{main.name}</p>
          <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-700 shrink-0" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="p-4 flex flex-col gap-4">
          {main.imageUrl && (
            <img src={main.imageUrl} alt="" className="w-full max-h-80 object-contain rounded-xl border border-gray-100 bg-gray-50" />
          )}
          <div>
            <p className="text-sm text-gray-700">
              {formatDuration(main.duration)} · <span className="font-semibold text-gray-900">{priceText(main.price)}</span>
            </p>
            {main.description && <p className="text-sm text-gray-600 mt-1 whitespace-pre-line">{main.description}</p>}
          </div>

          {addonList.length > 0 && (
            <div className="flex flex-col gap-4">
              {groupByCategory(addonList).map(([cat, items]) => (
                <div key={cat}>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">{cat}</p>
                  <div className="border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
                    {items.map(a => {
                      const on = preview.draftAddonIds.includes(a.id)
                      return (
                        <div key={a.id} className={`flex items-center gap-2 px-3 py-2.5 ${on ? 'bg-pink-50' : ''}`}>
                          <button type="button" onClick={() => onToggleAddon(a.id)} aria-pressed={on}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-900 leading-snug">{a.name}</p>
                              <p className="text-xs text-gray-500 leading-snug">
                                {formatDuration(a.duration)} · <span className="font-medium text-gray-700">{priceText(a.price)}</span>
                              </p>
                              {a.description && <p className="text-[11px] text-gray-400 leading-snug mt-0.5 line-clamp-2 whitespace-pre-line">{a.description}</p>}
                            </div>
                            <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-pink-600 text-white' : 'border border-gray-300 text-gray-500'}`}>
                              {on ? <Check size={13} /> : <Plus size={13} />}
                            </span>
                          </button>
                          {a.imageUrl && <AddonPhotoPeek url={a.imageUrl} />}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sticky bottom-0 bg-white border-t border-gray-100 p-4 flex flex-col gap-2">
          {n > 0 && (
            <p className="text-sm text-gray-700 text-center">
              Total time: <span className="font-semibold text-gray-900">{lengthText([main.id, ...preview.draftAddonIds], serviceMap)}</span>
            </p>
          )}
          <button type="button" onClick={onConfirm}
            className="w-full bg-pink-600 text-white rounded-xl py-3 text-sm font-semibold hover:bg-pink-700">
            Continue{n > 0 ? ` · ${n} add-on${n === 1 ? '' : 's'}` : ''}
          </button>
          {!preview.isNew && (
            <button type="button" onClick={onRemove} className="text-xs text-red-500 hover:underline self-center flex items-center gap-1">
              <Trash2 size={12} /> Remove this service
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Length of a main service plus its add-ons: "1h 30min (1h + 30min)".
 * Just the length when there are no add-ons.
 */
function lengthText(ids, serviceMap) {
  const parts = ids.map(id => serviceMap.get(id)?.duration ?? 30)
  const sum = parts.reduce((a, b) => a + b, 0)
  return parts.length > 1 ? `${formatDuration(sum)} (${parts.map(formatDuration).join(' + ')})` : formatDuration(sum)
}

/** Small photo-on-demand for an add-on row: click or hover to peek at its picture. */
function AddonPhotoPeek({ url }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="relative inline-flex shrink-0">
      <button type="button" onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        className="text-gray-400 hover:text-pink-600 p-1" aria-label="View photo">
        <ImageIcon size={15} />
      </button>
      {open && (
        <span className="absolute z-20 bottom-full right-0 mb-1 shadow-lg rounded-lg overflow-hidden border border-gray-200 bg-white">
          <img src={url} alt="" className="w-28 h-28 object-cover" />
        </span>
      )}
    </span>
  )
}

/** Read-only booking summary (shared shape with the API's `summarize`). */
export function BookingSummary({ summary, children }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      <div className="flex items-start gap-3 pb-3 border-b border-gray-100">
        <CalendarCheck size={18} className="text-pink-600 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900">{formatDateLabel(summary.date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <p className="text-sm text-gray-600">{formatMinutes(summary.start)} – {formatMinutes(summary.end)}</p>
        </div>
        {summary.code && (
          <div className="text-right shrink-0">
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Booking ID</p>
            <p className="font-mono font-bold text-gray-900 tracking-wider select-all">{summary.code}</p>
          </div>
        )}
      </div>
      {summary.guests.map(g => (
        <div key={g.index} className="pt-3">
          {summary.guests.length > 1 && <p className="text-xs font-bold text-pink-600 uppercase tracking-wide mb-1">{g.name}</p>}
          {g.services.map((s, i) => (
            <div key={i} className="flex justify-between gap-3 py-1 text-sm">
              <span className="text-gray-800">{s.name}<span className="text-gray-400"> · {s.tech} · {formatMinutes(s.start)}</span></span>
              <span className="text-gray-900 font-medium whitespace-nowrap">{priceText(s.price)}</span>
            </div>
          ))}
        </div>
      ))}
      {(() => {
        const varies = summary.guests.some(g => g.services.some(x => !(x.price > 0)))
        const subtotal = summary.subtotal ?? summary.total
        const taxRate = summary.taxRate ?? 0
        const taxAmount = summary.taxAmount ?? 0
        if (taxRate <= 0) {
          return (
            <>
            {summary.promoDiscount > 0 && <div className="flex justify-between pt-3 mt-2 border-t border-gray-100 text-sm text-green-700"><span>{summary.promoName}</span><span>−{fmt(summary.promoDiscount)}</span></div>}
            <div className="flex justify-between pt-3 mt-2 border-t border-gray-100 font-semibold text-gray-900 text-sm">
              <span>Total</span><span>{totalText(summary.total, varies)}</span>
            </div>
            </>
          )
        }
        const pct = (taxRate * 100).toFixed(2).replace(/\.?0+$/, '')
        return (
          <>
            <div className="flex justify-between pt-3 mt-2 border-t border-gray-100 text-sm text-gray-700">
              <span>Subtotal</span><span>{totalText(subtotal, varies)}</span>
            </div>
            {summary.promoDiscount > 0 && (
              <div className="flex justify-between text-sm text-green-700"><span>{summary.promoName}</span><span>−{fmt(summary.promoDiscount)}</span></div>
            )}
            <div className="flex justify-between text-sm text-gray-700">
              <span>Tax ({pct}%)</span>
              <span>{varies ? (taxAmount > 0 ? `${fmt(taxAmount)} + TBD` : 'TBD') : fmt(taxAmount)}</span>
            </div>
            <div className="flex justify-between pt-2 mt-1 border-t border-gray-100 font-semibold text-gray-900 text-sm">
              <span>Total</span><span>{totalText(summary.total, varies)}</span>
            </div>
          </>
        )
      })()}
      {children}
    </div>
  )
}
