import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Calendar from './Calendar.jsx'
import BigWindow from '../components/BigWindow.jsx'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Undo2, Search, X, Users, UserRound, Pencil, CheckCircle2, Clock, Play, Banknote, MoreHorizontal, Gift } from 'lucide-react'
import { runningTechs, visitStage, serviceProgress, VISIT_STAGES } from '../utils/inProgress.mjs'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { useAuth } from '../context/AuthContext'
import { atLeast } from '../utils/roles.js'
import ViewSwitch from '../components/checkout/ViewSwitch.jsx'
import { cleanView, gridClass, cartColsClass, stepSizes, bigSizes, VIEW_KEY } from '../utils/viewSize.mjs'
import CartPanel from '../components/checkout/CartPanel.jsx'
import PromoPicker from '../components/checkout/PromoPicker.jsx'
import PinStep from '../components/checkout/PinStep.jsx'
import PriceStep from '../components/checkout/PriceStep.jsx'
import PayScreen from '../components/checkout/PayScreen.jsx'
import CodeStep from '../components/checkout/CodeStep.jsx'
import DiscountStep from '../components/checkout/DiscountStep.jsx'
import PhoneStep from '../components/checkout/PhoneStep.jsx'
import ReferrerStep from '../components/checkout/ReferrerStep.jsx'
import EmailStep from '../components/checkout/EmailStep.jsx'
import GiftSaleStep from '../components/checkout/GiftSaleStep.jsx'
import NameStep from '../components/checkout/NameStep.jsx'
import ClientInfo from '../components/checkout/ClientInfo.jsx'
import ClientProfile from '../components/ClientProfile.jsx'
import SlotsStep from '../components/checkout/SlotsStep.jsx'
import VoidFlow from '../components/checkout/VoidFlow.jsx'
import { undoNeedsCode } from '../utils/voidReasons.mjs'
import { TechTile, ServiceTile } from '../components/checkout/Tiles.jsx'
import { buildAddonResolver } from '../utils/addons.mjs'
import { searchServices } from '../utils/serviceSearch.mjs'
import {
  addGroup, removeGroup, emptyCart, groupsOf, sanitizeCart, subtotalOf,
  setLinePrice, setDiscount, setClient, setCustomerName, nameOf, setPromo,
} from '../utils/checkoutCart.mjs'
import { fmt, torontoToday } from '../utils/calculations.js'
import { salonNowMinutes, formatMinutes, utcToSalon, salonToUtc } from '../utils/schedule.mjs'
import { planStart, findConflicts, findUnavailable, toItems, cartFromAppointment, floor5 } from '../utils/startService.mjs'
import { fill } from '../utils/adminTranslations.js'
import { dayLabel, assignAny, qualifiedRows, STAFF_OVERRUN_MIN } from '../utils/bookLater.mjs'
import { buildFairDay } from '../utils/fairDay.js'
import { toast } from '../components/Toast.jsx'
import { techsForWalkIn } from '../utils/availability.mjs'
import SplitServiceDialog from '../components/calendar/SplitServiceDialog.jsx'
import { SUGGEST_WAIT, effectiveSuggestMode, turnSystemOn } from '../utils/waitTime.mjs'
import { nextSlots, slotVerdict } from '../utils/nextBooking.mjs'

const CART_KEY = 'checkout_cart'
const LAST_KEY = 'checkout_last_sale'
// A tech with no "who can do it" rows yet may do everything.
function techCanDo(techServices, techId, serviceId) {
  const rows = techServices.filter(r => r.tech_id === techId)
  return rows.length === 0 || rows.some(r => r.service_id === serviceId)
}
// "Nail Enhancement/Extension": allow a line break after a slash so long names wrap neatly.
const breakable = s => String(s ?? '').replace(/\//g, '/\u200b')
// Exact time for the "undo needs the void code" rule (a stale state value could skip the code)
const clockNow = () => Date.now()
const FRESH_KEY = 'checkout_fresh_seen'
const readJson = key => { try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null } }
const formatMinutes24 = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const writeJson = (key, v) => { try { if (v == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ } }

/**
 * Big-block checkout (walk-in core home screen). Steps:
 *   services (group → service) → (addons) → (price) → who is doing it (+ PIN) → back to services … → pay
 *   side trips from the cart: change price / discount (access code), add phone
 * The cart and the last sale (for "Undo last sale") live in sessionStorage so a
 * refresh doesn't lose them.
 */
// slot = { date, startMin, techId }: opened from a Calendar slot as an overlay. Same big-button menu, but the last button books
// the services into that slot (clicked tech first) instead of taking payment. onClose / onBooked(appointment) belong to the Calendar.
export default function Checkout({ slot = null, onClose = null, onBooked = null, onDetailed = null }) {
  const { t, svcName, lang } = useLanguage()
  const { role } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const apptParam = searchParams.get('appointment')
  // The "New booking" menu item sends { fresh: <timestamp> } every click: that always starts an empty sale
  const location = useLocation()
  const freshKey = location.state?.fresh ?? null
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  // Is this arrival a "New booking" click we have not handled yet? Decided ONCE, before anything is remembered: opening Checkout
  // from another tab (Reports, Calendar...) must start empty, while a plain reload (same click, already handled) keeps the cart.
  const [freshNew] = useState(() => {
    let handled = null
    try { handled = sessionStorage.getItem(FRESH_KEY) } catch { /* ignore */ }
    return freshKey != null && String(freshKey) !== handled
  })
  const [seenFresh, setSeenFresh] = useState(freshKey)
  useEffect(() => {
    if (freshKey != null) { try { sessionStorage.setItem(FRESH_KEY, String(freshKey)) } catch { /* ignore */ } }
  }, [freshKey])
  const [cart, setCart] = useState(() => {
    // A reload keeps location.state: only start empty for a click we have not handled yet
    if (slot) return emptyCart()
    return freshNew ? emptyCart() : sanitizeCart(readJson(CART_KEY))
  })
  // home = the service groups (first screen) | pickTech | pin | addons | price | pay | code | pickLine | linePrice | discount | name | phone | inProgress | slots | undo | void
  const [step, setStep] = useState(() => (!slot && searchParams.get('inprogress') === '1' ? 'inProgress' : 'home'))
  const [, setTechId] = useState(null)
  const [view, setViewState] = useState(() => { try { return cleanView(localStorage.getItem(VIEW_KEY)) } catch { return cleanView() } })
  const setView = v => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ } }
  const [profileClient, setProfileClient] = useState(null) // { id, name } — "View client profile" on an In progress card
  const [deskPromos, setDeskPromos] = useState([]) // online promos this client may use at the front desk
  const [promoOpen, setPromoOpen] = useState(false)
  const [menuFor, setMenuFor] = useState(null) // In progress card whose "..." menu is open
  const [pinId, setPinId] = useState(null) // an appointment sent here from the Calendar: kept on the In progress list even if it starts later
  const [infoOpen, setInfoOpen] = useState(false)   // read-only details of the client already on the sale
  const [returnStep, setReturnStep] = useState(null) // after Add name / Add phone, go back here instead of the first screen
  const [bookPrompt, setBookPrompt] = useState(null) // { date, min } waiting for Yes
  const [slotsKey, setSlotsKey] = useState(0)        // bump to reload the free times
  const [query, setQuery] = useState('')      // search box on the services step: finds services by name, group or price
  const [cat, setCat] = useState(null)      // category open on the services step (null = category buttons)
  const [collector, setCollector] = useState(null) // { id, name }: the tech who entered their PIN to take this payment (staff PINs on)
  const [draft, setDraft] = useState(null)   // { main, addons: [service], prices: { [id]: number } }
  const [priceFor, setPriceFor] = useState(null)
  const [payCart, setPayCart] = useState(null) // the cart being paid (kept after the cart is cleared)
  const [unlocked, setUnlocked] = useState(false) // access code entered for this customer
  const [after, setAfter] = useState(null)        // where the access code leads: 'pickLine' | 'discount'
  const [editLine, setEditLine] = useState(null)
  const [lastSale, setLastSale] = useState(() => (slot ? null : readJson(LAST_KEY))) // { slipId, at, total, cart }
  const [now, setNow] = useState(() => Date.now())
  const [startBusy, setStartBusy] = useState(false)
  // Staff recommendation → wait time: today's turns, the "Did the client ask for …?" question, its answer
  const [turnLoad, setTurnLoad] = useState(null)
  const [askReq, setAskReq] = useState(null)       // tech tapped who isn't next
  const [bookAny, setBookAny] = useState(false)    // Book a time: "Any professional" (flexible_any switch) — the system picks the techs
  const [referrer, setReferrer] = useState({ id: null, name: '' })   // who referred the cart's client ("Referred by")
  const [emailQueued, setEmailQueued] = useState(null) // client id whose email was typed on this sale: the verification link goes out when it is paid
  const [emailFor, setEmailFor] = useState(false)   // the "Add email" card is open for the cart's client
  const [nameAsk, setNameAsk] = useState(false)   // Start service pressed with no name: "add a name?" (or skip = walk-in)
  const [resumePay, setResumePay] = useState(false)
  const [paySale, setPaySale] = useState(null) // bill as it stands with the payment method chosen on the Pay screen // an edit (price / discount / name / phone) was opened from the Pay screen: come back to it afterwards
  const [confirmBox, setConfirmBox] = useState(null) // { message, onYes }: the app's own big-button yes/no window (never the browser's confirm box)
  const [splitOffer, setSplitOffer] = useState(null) // check-in offer to split a visit between techs: { apptId, guestIndex }
  const [arriveFor, setArriveFor] = useState(null) // In progress → Arrived: { appt, time } waiting for Start now / Save time
  const [calPick, setCalPick] = useState(false)  // the calendar overlay is open to choose the tech and the time in one click
  const [pendingBook, setPendingBook] = useState(null) // Book a time picked before any name was given: { date, min }
  const [startAfterName, setStartAfterName] = useState(false) // the Add name screen was opened from that prompt: start when it is done
  const [startPrompt, setStartPrompt] = useState(null) // { plan, conflicts, today } — tech not free for the whole service
  const [notice, setNotice] = useState('')
  const [voidCtx, setVoidCtx] = useState(null) // { kind: 'cancel', appt } | { kind: 'undo' }
  const [started, setStarted] = useState([]) // appointments in the chair, not checked out yet (plus open visits from the past 7 days, marked previous)
  const [progTab, setProgTab] = useState('today') // In progress: 'today' | 'previous'
  const baselineRef = useRef(null) // JSON of the lines an In progress customer was loaded with, to tell if they were edited

  // "New booking" clicked (again): throw away whatever was on screen and start a clear booking
  if (freshKey != null && freshKey !== seenFresh) {
    setSeenFresh(freshKey)
    try { sessionStorage.setItem(FRESH_KEY, String(freshKey)) } catch { /* ignore */ }
    setCart(emptyCart()); setStep('home'); setCat(null); setDraft(null); setTechId(null); setPayCart(null)
    setUnlocked(false); setNotice(''); setInfoOpen(false); setReturnStep(null)
    setEditLine(null); setVoidCtx(null); setStartPrompt(null); setBookPrompt(null); setPriceFor(null)
  }

  useEffect(() => {
    Promise.all([
      db.getTechs(), db.getServices(), db.getSettings(), db.getServiceCategories(),
      db.getMainCategoryAddons(), db.getCategoryAddonExclusions(), db.getTechServices(), db.getDiscountPresets(),
    ]).then(([techs, services, settings, categories, offers, exclusions, techServices, presets]) => {
      setData({
        techs: techs.filter(x => x.is_active).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)),
        services: services.filter(s => s.is_active),
        settings, techServices, presets,
        resolver: buildAddonResolver({ services: services.filter(s => s.is_active), categories, offers, exclusions }),
      })
    }).catch(e => setError(e.message || String(e)))
  }, [])

  // Online promos the client has that the front desk may redeem (owner's checkbox); none for an unknown client
  const promoClientId = cart.client?.id ?? null
  useEffect(() => {
    let live = true
    if (!promoClientId) { Promise.resolve().then(() => live && setDeskPromos([])); return () => { live = false } }
    db.getFrontDeskPromos(promoClientId).then(r => { if (live) setDeskPromos(r) }).catch(() => {})
    return () => { live = false }
  }, [promoClientId])

  // Put an appointment (Calendar → Checkout, or the In progress list) into the cart, ready to pay.
  // stay = keep the current screen (the In progress list) so staff can click through customers.
  function loadAppointment(appt, { inProgress = false, stay = false } = {}) {
    const r = cartFromAppointment(appt, { services: data.services, isAddon: data.resolver.isAddon })
    if (r.error) { setNotice(r.error === 'gone' ? t.wk_apptGone : t.wk_apptMissingSvc); return }
    baselineRef.current = JSON.stringify(r.cart.lines)
    setCart(inProgress ? { ...r.cart, inProgress: true } : r.cart); setPayCart(null); setUnlocked(false); setTechId(null); setDraft(null)
    if (!stay) setStep('home')
  }

  // In progress list: is another customer's sale (or a half-built walk-in) on screen that would be lost?
  const usePins = String(data?.settings.kiosk_use_pins) === 'true'
  const payPins = usePins && !!data?.techs.some(x => x.has_pin)
  const giftOn = String(data?.settings.gift_cards_enabled) === 'true'          // owner switch: gift cards (migration 074)
  const giftPin = !!data?.techs.some(x => x.has_pin)                            // selling a card asks for a staff PIN whenever any tech has one, even with PINs off for payments
  const dropGift = () => setCart(c => (c.giftSale ? emptyCart() : c))            // leaving a gift card sale half-way: forget it
  function blocksSwitch(apptId) {
    if (cart.appointmentId === apptId || cart.lines.length === 0) return false
    if (!cart.appointmentId) return true
    return baselineRef.current != null && JSON.stringify(cart.lines) !== baselineRef.current // edited, not paid yet
  }
  // Tap a customer: their checkout appears in the cart on the right; no screen change
  // Pay button on an In progress card: loads that customer and goes straight to the payment (PIN first when the owner uses PINs).
  function payStarted(a) {
    let c = cart
    if (cart.appointmentId !== a.id) {
      if (blocksSwitch(a.id)) { setNotice(t.wk_finishFirst); return }
      const r = cartFromAppointment(a, { services: data.services, isAddon: data.resolver.isAddon })
      if (r.error) { setNotice(r.error === 'gone' ? t.wk_apptGone : t.wk_apptMissingSvc); return }
      baselineRef.current = JSON.stringify(r.cart.lines)
      c = { ...r.cart, inProgress: true }
      setCart(c); setUnlocked(false); setTechId(null); setDraft(null)
    }
    setPayCart(c); setCollector(null); setStep(payPins ? 'collector' : 'pay')
  }

  function selectStarted(a) {
    if (cart.appointmentId === a.id) return
    if (blocksSwitch(a.id)) { setNotice(t.wk_finishFirst); return }
    loadAppointment(a, { inProgress: true, stay: true })
  }
  // Edit button on a customer: open their services to change them
  function editStarted(a) {
    if (cart.appointmentId === a.id) { setTechId(null); setDraft(null); setStep('home'); return }
    if (blocksSwitch(a.id)) { setNotice(t.wk_finishFirst); return }
    loadAppointment(a, { inProgress: true })
  }

  // /checkout?appointment=<id> (Calendar → Checkout): pay for a booked / started appointment.
  useEffect(() => {
    if (!data || !apptParam) return
    let alive = true
    // Calendar → Checkout behaves as if Pay was tapped on that visit's In progress card (payment screen, or the PIN step first).
    // A booking that is not on that list yet (later today) opens straight on its services instead.
    Promise.all([db.getAppointment(apptParam), db.getStartedAppointments(apptParam).catch(() => [])]).then(([appt, list]) => {
      if (!alive) return
      setPinId(apptParam)
      setSearchParams({}, { replace: true })
      const card = list.find(x => x.id === apptParam)
      if (card && !slot) {
        setStarted(list); setNow(Date.now()); setProgTab(card.previous ? 'previous' : 'today')
        // Same as tapping Pay on that card: straight to the payment screen (or the PIN step first when PINs are on)
        payStarted(card)
      } else loadAppointment(appt)
    }).catch(e => { if (alive) setNotice(e.message || String(e)) })
    return () => { alive = false }
  }, [data, apptParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Who is being served right now (refreshed each time we are back on the first screen).
  useEffect(() => {
    if (!data || slot || (step !== 'home' && step !== 'inProgress')) return
    let alive = true
    const load = () => db.getStartedAppointments(pinId).then(a => { if (alive) { setStarted(a); setNow(Date.now()) } }).catch(() => {})
    load()
    const id = setInterval(load, 60000)   // booked customers join the list as their time passes
    return () => { alive = false; clearInterval(id) }
  }, [data, step, pinId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The sidebar's "In progress" link is /checkout?inprogress=1; the address follows the screen
  // so the sidebar can highlight it, and the plain Checkout link brings the first screen back.
  const wantProgress = searchParams.get('inprogress') === '1'
  const [prevWant, setPrevWant] = useState(wantProgress)
  if (prevWant !== wantProgress) {   // the address changed (sidebar click): follow it while rendering
    setPrevWant(wantProgress)
    if (wantProgress && step !== 'inProgress') setStep('inProgress')
    else if (!wantProgress && step === 'inProgress') setStep('home')
  }
  useEffect(() => {
    const p = new URLSearchParams(searchParams)
    if (step === 'inProgress' && !wantProgress) { p.set('inprogress', '1'); setSearchParams(p, { replace: true }) }
    else if (step !== 'inProgress' && wantProgress) { p.delete('inprogress'); setSearchParams(p, { replace: true }) }
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!slot) writeJson(CART_KEY, cart) }, [cart]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!slot) writeJson(LAST_KEY, lastSale) }, [lastSale]) // eslint-disable-line react-hooks/exhaustive-deps
  // Tick while an undo is possible, so the button disappears on time.
  useEffect(() => {
    if (!lastSale) return
    const id = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(id)
  }, [lastSale])

  // Referral bonus (migration 073): needs the loyalty program on and a bonus above 0 (Loyalty settings)
  const referralBonus = Math.max(0, parseInt(data?.settings.referral_bonus_credits, 10) || 0)
  const referralOn = String(data?.settings.loyalty_enabled).toLowerCase() === 'true' && referralBonus > 0
  const referralClientId = referralOn ? cart.client?.id ?? null : null
  useEffect(() => {
    if (!referralClientId) return undefined
    let alive = true
    db.getReferrerName(referralClientId).then(name => { if (alive) setReferrer({ id: referralClientId, name }) }).catch(() => {})
    return () => { alive = false }
  }, [referralClientId])
  const allowSkip = String(data?.settings.checkout_allow_skip) !== 'false' // Admin → Checkout: no Skip button on the name / phone questions when off
  // Staff PINs on (and at least one tech has a PIN): the tech taking payment enters their PIN before the total shows
  const codeSet = String(data?.settings.kiosk_access_code_set) === 'true'
  const voidCodeSet = String(data?.settings.kiosk_void_code_set) === 'true'
  const taxRate = Number(data?.settings.tax_rate) || 0
  const undoMs = (Number(data?.settings.kiosk_undo_minutes) || 3) * 60000
  const undoLeft = lastSale ? lastSale.at + undoMs - now : 0

  // ── Staff recommendation: "Accumulated wait time Minus service time" ──────
  // Only the tech who is next is shown (no minutes), so the line stays simple for staff.
  const turnOn = !!data && turnSystemOn(data.settings)   // owner's turn-system switch (Admin → Turn rotation)
  const waitMode = turnOn && effectiveSuggestMode(data?.settings) === SUGGEST_WAIT
  // Today's bookings are loaded whenever the tech list opens: each tech's next booking is shown on it,
  // and (turn system on) the recommended tech is worked out from the same data.
  useEffect(() => {
    if (step !== 'pickTech') return
    let alive = true
    const today = torontoToday()
    db.getDayLoad(today).then(d => { if (alive) setTurnLoad({ date: today, ...d }) }).catch(() => { if (alive) setTurnLoad(null) })
    return () => { alive = false }
  }, [step])
  // Everyone's situation for this service starting now: free techs first (fair share), then who frees up soonest;
  // reason 'off' = not working. Used for the Next tag and for "Any professional".
  const walkRows = useMemo(() => {
    if (!turnLoad || !draft || !data) return null
    const ids = data.techs.filter(x => techCanDo(data.techServices, x.id, draft.main.id)).map(x => x.id)
    // Same "no rows = can do everything" rule as the tiles
    const rows = [...data.techServices, ...ids.filter(id => !data.techServices.some(r => r.tech_id === id)).map(id => ({ tech_id: id, service_id: draft.main.id }))]
    const day = buildFairDay({ dayLoad: turnLoad, date: turnLoad.date, techs: data.techs, techServices: rows, cleanup: Number(data.settings.booking_cleanup_min ?? 5) || 0 })
    if (!day) return null
    const len = [draft.main, ...draft.addons].reduce((sum, x) => sum + (Number(x.duration_min) || 30), 0)
    const start = floor5(salonNowMinutes())
    return techsForWalkIn(day, { serviceId: draft.main.id, start, end: start + len }).filter(r => ids.includes(r.techId))
  }, [turnLoad, draft, data])
  const nextTechId = useMemo(() => (turnOn ? walkRows?.find(r => r.free)?.techId ?? null : null), [turnOn, walkRows])

  // Each tech's next booking today (shown on the tech list)
  const nextMap = useMemo(() => (turnLoad ? nextSlots({ items: turnLoad.items, blocks: turnLoad.blocks, nowMs: now }) : new Map()), [turnLoad, now])

  // Mains at least one active tech can do. A tech with no "who can do it" rows yet may do everything.
  const mains = useMemo(() => {
    if (!data) return []
    const ok = s => data.techs.some(x => techCanDo(data.techServices, x.id, s.id))
    return data.resolver.mains(ok).filter(ok)
  }, [data])

  const cartMains = useMemo(() => (data ? groupsOf(cart).map(g => data.services.find(s => s.id === g.main.serviceId)).filter(Boolean) : []), [cart, data])
  const svcOf = id => data?.services.find(s => s.id === id)
  const payBack = useRef(null) // PayScreen's own step-back, used by the top Back button
  const inPay = step === 'pay' || step === 'collector' // paying: the cart is locked except price / discount / name / phone
  const anyPicked = cart.lines.some(l => l.any) // a service was added with "Any professional"

  function newCustomer() { setBookAny(false); setCart(emptyCart()); setUnlocked(false); setPayCart(null); setCollector(null); backToTech() }
  // Back to the first screen (the service groups), dropping anything half-chosen.
  function backToTech() { setTechId(null); setDraft(null); setPriceFor(null); setEditLine(null); setAfter(null); setCat(null); setReturnStep(null); setPendingBook(null); setStep('home') }
  // Add name / Add phone: back to where it was opened (the free-times screen) or the first screen.
  function finishInfo() { const r = returnStep; setReturnStep(null); if (r) setStep(r); else backToTech() }

  // The service is chosen first; this is "who is doing it" (PIN if that tech has one), then it goes on the cart.
  // Wait-time mode: picking someone other than the tech who is next asks whether the client asked for them
  // (a requested service costs that tech only half its minutes).
  function pickTech(x) {
    if (waitMode && nextTechId && x.id !== nextTechId) { setAskReq(x); return }
    choose(x, false)
  }

  function choose(x, requested) {
    setAskReq(null)
    setTechId(x.id)
    addToCart(x.id, draft, requested)
  }

  function addToCart(tid, d = draft, requested = false, any = false) {
    const priced = s => ({ service: s, price: s.price > 0 ? s.price : d.prices[s.id] })
    setCart(c => addGroup(c, tid, priced(d.main), d.addons.map(priced), requested, any))
    backToTech()
  }

  // "Any professional" on the tech list (flexible_any switch on): the service goes on the cart with the tech who
  // would take it right now as a stand-in. Start service uses that tech; Book a time lets the engine choose.
  // Calendar overlay result: that column's tech does the service, and the clicked time goes straight to the "Book it?" window
  function pickFromCalendar({ date, startMin, techId }) {
    setCalPick(false)
    setTechId(techId)
    addToCart(techId, draft, false)
    askBook(date, startMin)
  }

  function pickAnyTech() {
    // Skip anyone who isn't working or isn't free right now: first a tech free now (the Next tag first), else whoever is working and frees up soonest
    const rows = walkRows ?? []
    const best = rows.find(r => r.free) ?? rows.find(r => r.reason === 'busy' || r.reason === 'short')
    const free = pickable.find(r => !r.until && !r.bookedUntil && r.slot?.ok !== false && (!rows.length || r.x.id === best?.techId))
    const stand = pickable.find(r => r.x.id === nextTechId) ?? free ?? pickable.find(r => r.x.id === best?.techId) ?? pickable[0]
    if (!stand) return
    setAskReq(null); setTechId(stand.x.id)
    addToCart(stand.x.id, draft, false, true)
  }

  function pickService(s) {
    if (data.resolver.clashWith(s, cartMains)) return
    const addons = data.resolver.addonsFor(s)
    const d = { main: s, addons: [], prices: {} }
    if (addons.length) { setDraft(d); setStep('addons') } else proceed(d)
  }

  // Ask for the price of each chosen service that has none, then ask who is doing it.
  function proceed(d) {
    const needs = [d.main, ...d.addons].find(s => !(s.price > 0) && d.prices[s.id] == null)
    if (needs) { setDraft(d); setPriceFor(needs); setStep('price'); return }
    // Opened from a calendar slot: the tech whose column was clicked does it (when they can); otherwise ask as usual
    if (slot && data.techs.some(x => x.id === slot.techId) && techCanDo(data.techServices, slot.techId, d.main.id)) { setTechId(slot.techId); addToCart(slot.techId, d); return }
    setDraft(d); setTechId(null); setStep('pickTech')
  }

  // "Switch staff member" on the busy / not-working warning: take that tech's service off the cart and
  // reopen the tech menu for it, so another tech can be picked (the add-ons come back with it).
  function switchTech() {
    const first = startPrompt?.conflicts?.[0]?.techId ?? startPrompt?.unavailable?.[0]?.techId
    const gs = groupsOf(cart)
    const g = gs.find(x => x.main.techId === first) ?? gs[0]
    const main = g && svcOf(g.main.serviceId)
    if (!main) { setStartPrompt(null); return }
    const addons = g.addons.map(l => svcOf(l.serviceId)).filter(Boolean)
    const prices = Object.fromEntries([g.main, ...g.addons].map(l => [l.serviceId, l.price]))
    setCart(c => removeGroup(c, g.main.id))
    setStartPrompt(null); setPayCart(null)
    setDraft({ main, addons, prices }); setTechId(null); setStep('pickTech')
  }

  // Back from an edit that was opened on the Pay screen: reopen the payment with the updated cart (PIN already given stays given).
  useEffect(() => {
    if (resumePay && step === 'home' && payCart) {
      // Reacting to a navigation that other handlers perform (the edit screens all end on 'home'), so an effect is the simplest place
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResumePay(false); setPayCart(cart); setStep(payPins && !collector ? 'collector' : 'pay')
    }
  }, [resumePay, step, payCart, cart, payPins, collector])

  // Price change / discount: the access code once per customer.
  function needsCode(target) {
    if (unlocked) { setStep(target); return }
    setAfter(target); setStep('code')
  }

  // Start service: put the cart on the calendar as a started walk-in appointment (now, back to back per tech).
  const cartNow = cart // startService / commitStart take the cart as an argument (default: this render's), so a name just added counts

  // Start service with nobody named yet asks once for a name; "Skip" starts it as a walk-in (name/phone can still be added later).
  // Then, when there is no phone number on file either, asks once for that too ("Skip" starts anyway).
  function pressStart(c = cartNow, skippedName = false) {
    if (c.appointmentId) return startService(c)
    // No Skip allowed: go straight to the Name / Phone screen (it carries on to start / book when saved)
    const ask = which => { if (allowSkip) return setNameAsk(which); setStartAfterName(true); setReturnStep(null); setStep(which === 'phone' ? 'phone' : 'name') }
    if (!c.client && !nameOf(c) && !skippedName) return ask('name')
    if (!c.client || (c.client.created && !c.client.phone)) return ask('phone')
    startService(c)
  }

  async function startService(cart = cartNow) {
    if (startBusy || cart.lines.length === 0) return
    setStartBusy(true)
    try {
      const today = slot ? slot.date : torontoToday()
      const plan = planStart({ cart, services: data.services, nowMin: slot ? slot.startMin : floor5(salonNowMinutes()) })
      const day = await db.getDayLoad(today)
      const conflicts = findConflicts({ plan, items: day.items, blocks: day.blocks, today })
      const unavailable = findUnavailable({ plan, shiftData: day.shiftData, today })
      if (conflicts.length || unavailable.length) setStartPrompt({ plan, conflicts, unavailable, today, cart })
      else await commitStart(plan, today, false, cart)
    } catch (e) {
      toast(`${t.wk_startFailed} (${e.message || e})`, 'error')
    }
    setStartBusy(false)
  }

  async function commitStart(plan, today, allowOverlap, cart = cartNow) {
    setStartBusy(true)
    try {
      const client = cart.client ? await db.getClientById(cart.client.id).catch(() => null) : null
      const row = await db.createAppointment({
        client_id: cart.client?.id ?? null, customer_name: nameOf(cart) || 'Walk-in',
        customer_phone: client?.phone || '', customer_email: client?.email || null,
        source: slot ? 'staff' : 'walk_in', status: slot ? 'booked' : 'started', total_price: subtotalOf(cart),
      }, toItems(plan, today), { allowOverlap })
      setStartPrompt(null)
      if (slot) { toast(fill(t.wk_booked, { name: nameOf(cart) || t.wk_walkIn, when: whenText(slot.date, slot.startMin) })); onBooked?.(row); return }
      toast(t.wk_started)
      newCustomer()
    } catch (e) {
      if (e.code === 'OVERLAP') setStartPrompt({ plan, conflicts: [], unavailable: [], today, cart }) // someone booked it a moment ago
      else { setStartPrompt(null); toast(`${t.wk_startFailed} (${e.message || e})`, 'error') }
    }
    setStartBusy(false)
  }

  // Book a time (customer phoned, comes later): needs a name or phone, then the chosen time is confirmed.
  function askBook(date, min) {
    if (!cart.client && !nameOf(cart)) { setPendingBook({ date, min }); setNotice(t.wk_needNameBook); setReturnStep('slots'); setStep('name'); return }
    setBookPrompt({ date, min })
  }

  // Booking a time with no name yet: the time picked is kept while the name (then the phone number) is asked,
  // and the "Yes, book it" window opens afterwards, so the time never has to be picked again.
  function bookInfoDone(nc, phoneAsked) {
    const pb = pendingBook
    if (!pb) return false
    setNotice('')
    // An existing client already has their number on file (the cart only keeps it for a client made at this sale): ask only for a typed name or a new client
    if (!phoneAsked && (!nc.client || (nc.client.created && !nc.client.phone))) { setStep('phone'); return true } // name saved, phone number next (returnStep stays 'slots')
    setPendingBook(null); setReturnStep(null); setStep('slots'); setBookPrompt(pb)
    return true
  }

  async function commitBook() {
    if (!bookPrompt || startBusy) return
    setStartBusy(true)
    const { date, min } = bookPrompt
    try {
      let plan = planStart({ cart, services: data.services, nowMin: min })
      let flexible = false
      if ((bookAny || anyPicked) && String(data.settings.flexible_any) === 'true') {
        // Any professional: pick the techs now (packing first), the booking stays movable until the visit starts
        const dl = await db.getDayLoad(date)
        const day = buildFairDay({ dayLoad: { date, ...dl }, date, techs: data.techs, techServices: qualifiedRows(data.techs, data.techServices, data.services), cleanup: Number(data.settings.booking_cleanup_min ?? 5) || 0, overrun: STAFF_OVERRUN_MIN })
        const anyPlan = day ? assignAny({ day, cart, services: data.services, start: min, interval: Number(data.settings.booking_slot_interval_min) || 15 }) : null
        if (!anyPlan) { setBookPrompt(null); toast(t.wk_slotTaken, 'error'); setSlotsKey(k => k + 1); setStartBusy(false); return }
        plan = anyPlan; flexible = true
      }
      const client = cart.client ? await db.getClientById(cart.client.id).catch(() => null) : null
      await db.createAppointment({
        client_id: cart.client?.id ?? null, customer_name: nameOf(cart), customer_phone: client?.phone || '', customer_email: client?.email || null,
        source: 'staff', status: 'booked', total_price: subtotalOf(cart),
      }, toItems(plan, date).map(it => (flexible ? { ...it, tech_requested: false, flexible: true } : it)))
      toast(fill(t.wk_booked, { name: nameOf(cart), when: whenText(date, min) }))
      setBookPrompt(null)
      newCustomer()
    } catch (e) {
      setBookPrompt(null)
      if (e.code === 'OVERLAP') { toast(t.wk_slotTaken, 'error'); setSlotsKey(k => k + 1) }
      else toast(`${t.wk_bookFailed} (${e.message || e})`, 'error')
    }
    setStartBusy(false)
  }

  // Undo the last sale (VoidFlow already collected the code, if needed, and the reason).
  async function undo(reason) {
    if (!lastSale) return
    await db.undoCheckoutSale(lastSale.slipId, lastSale.cart?.appointmentId ?? null, reason)
    // Give the services back so the sale can be fixed and paid again.
    if (cart.lines.length === 0 && lastSale.cart) setCart(sanitizeCart(lastSale.cart))
    setLastSale(null); setVoidCtx(null)
    toast(t.wk_undone)
    backToTech()
  }

  // A booked customer who never came in: mark the appointment a no-show (no code needed; nothing was served).
  function markNoShow(appt) {
    setConfirmBox({ message: fill(t.wk_noShowConfirm, { name: appt.customer_name || t.wk_walkIn }), onYes: () => doNoShow(appt) })
  }
  async function doNoShow(appt) {
    try {
      await db.setAppointmentStatus(appt.id, 'no_show')
      setStarted(list => list.filter(a => a.id !== appt.id))
      toast(t.wk_noShowDone)
    } catch (e) { setNotice(e.message || String(e)) }
  }

  // Visit stages on an In progress card (tracking only, migrations 060-061): Arrived = waiting, Start = the tech began work,
  // Finish = the tech is done (below), Paid = checkout. Anything nobody marked is filled in at checkout (Start = the scheduled
  // start, Finish = checkout).
  async function markStage(appt, kind, hhmm) {
    try {
      let atIso = null
      if (hhmm) { const [h, m] = hhmm.split(':').map(Number); atIso = salonToUtc(torontoToday(), h * 60 + m).toISOString() }
      if (kind === 'arrive') await db.setServiceArrived(appt.id, atIso)
      else await db.setServiceStart(appt.id, atIso)
      setArriveFor(null)
      db.getStartedAppointments(pinId).then(a => { setStarted(a); setNow(Date.now()) }).catch(() => {})
      toast(kind === 'arrive' ? t.wk_arrivedDone : t.wk_startedDone)
      if (kind === 'arrive') db.findSplitOffer(appt.id).then(o => { if (o) setSplitOffer(o) })
    } catch (e) { setNotice(e.message || String(e)) }
  }

  // "Tech finished": the tech's running service ends now, so their time opens up at once (counted in Reports → Early finishes;
  // wait-time turns still count the booked length, so it earns no extra turn priority).
  function techFinished(appt, techId) {
    const name = data.techs.find(x => x.id === techId)?.name ?? ''
    setConfirmBox({ message: fill(t.wk_finishConfirm0, { name }), onYes: () => doFinish(appt, techId, name) })
  }
  async function doFinish(appt, techId, name) {
    try {
      const mins = await db.techFinishedEarly(appt.id, techId)
      db.getStartedAppointments(pinId).then(a => { setStarted(a); setNow(Date.now()) }).catch(() => {})
      toast(mins ? fill(t.wk_finishedDone, { name, min: mins }) : mins === 0 ? t.wk_finishedRecorded : t.wk_finishedNothing)
    } catch (e) { setNotice(e.message || String(e)) }
  }

  // Cancel a started service from the In progress list.
  async function cancelStarted(appt, reason) {
    await db.setAppointmentStatus(appt.id, 'cancelled', { cancel_reason: `Cancelled at checkout: ${reason}` })
    setStarted(list => list.filter(a => a.id !== appt.id))
    setVoidCtx(null)
    toast(t.wk_cancelled)
    setStep('inProgress')
  }

  if (error) return <p className="p-8 text-xl text-red-600">{error}</p>
  if (!data) return <p className="p-8 text-xl text-gray-400">{t.loading}</p>

  const title = {
    home: cat ? cat : t.wk_selectService, pickTech: t.wk_selectTech,
    addons: fill(t.wk_extrasFor, { name: svcName(draft?.main) }), collector: t.wk_collectTitle, pay: t.wk_pay, pickLine: t.wk_pickLine, inProgress: t.wk_inProgressTitle, slots: t.wk_bookTitle,
  }[step] ?? ''
  const z = stepSizes(view)
  const b = bigSizes(view)
  const bigBtn = `${z.btn} rounded-2xl border-2 border-gray-300 bg-white px-6 font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100`
  const whenText = (date, min) => `${dayLabel(date, { today: torontoToday(), locale: lang === 'vi' ? 'vi-VN' : 'en-CA', todayWord: t.wk_today, tomorrowWord: t.wk_tomorrow })} ${formatMinutes(min)}`
  const timeOf = ms => formatMinutes(utcToSalon(new Date(ms)).minutes)
  const conflictLine = c => {
    const name = data.techs.find(x => x.id === c.techId)?.name ?? ''
    if (c.kind === 'blocked') return fill(t.wk_blockedAt, { name, time: timeOf(c.startMs) })
    return c.busyNow ? fill(t.wk_busyUntil, { name, time: timeOf(c.endMs) }) : fill(t.wk_apptAt, { name, time: timeOf(c.startMs) })
  }
  const unavailableLine = c => {
    const name = data.techs.find(x => x.id === c.techId)?.name ?? ''
    if (c.kind === 'afterClose') return fill(t.wk_afterClose, { name, close: formatMinutes(c.closeMin), end: formatMinutes(c.endMin) })
    if (c.kind === 'outsideShift') return fill(t.wk_outsideShift, { name, from: formatMinutes(c.shiftStart), to: formatMinutes(c.shiftEnd), end: formatMinutes(c.endMin) })
    const why = { noHours: t.wk_why_noHours, dayOff: t.wk_why_dayOff, time_off: t.wk_why_timeOff, closed: t.wk_why_closed }[c.kind]
    return fill(t.wk_unavailable, { name, reason: c.reason ? `${why}: ${c.reason}` : why })
  }
  // Until when a tech is in the chair right now (null = free). Only customers actually started count.
  // Customers booked for right now who have not been started yet ("dueOnly") are held back as "Booked until …":
  // the chair is theirs on the calendar, but they may not have arrived, so it is a softer note than "Busy".
  const busyInfo = id => {
    let u = 0, bu = 0
    for (const a of started) {
      if (a.previous) continue
      for (const i of a.items ?? []) {
        if (i.active === false || i.tech_id !== id) continue
        const st = Date.parse(i.start_at), en = Date.parse(i.end_at)
        if (!(st <= now && now < en)) continue
        if (a.dueOnly) { if (en > bu) bu = en } else if (en > u) u = en
      }
    }
    return { until: u || null, bookedUntil: u ? null : (bu || null) }
  }
  // Each tech's next booking today, red when this service would run into it, green when it fits before it.
  const serviceLen = draft ? [draft.main, ...draft.addons].reduce((sum, x) => sum + (Number(x.duration_min) || 30), 0) : 0
  const slotFor = (id, freeAt) => {
    if (!turnLoad) return null
    const sl = nextMap.get(id)
    const v = slotVerdict(sl, { fromMs: Math.max(now, freeAt || 0), lenMin: serviceLen, cleanupMin: Number(data.settings.booking_cleanup_min ?? 5) || 0 })
    return sl
      ? { ok: v === 'ok', text: fill(t.wk_nextBooking, { time: `${timeOf(sl.startMs)}–${timeOf(sl.endMs)}` }) }
      : { ok: true, text: t.wk_noMoreToday }
  }
  // Techs who can do the chosen service, the free ones first (wait-time mode: the tech who is next first).
  const pickable = step === 'pickTech' && draft
    ? data.techs.filter(x => techCanDo(data.techServices, x.id, draft.main.id))
        .map(x => ({ x, ...busyInfo(x.id) }))
        .map(r => ({ ...r, slot: slotFor(r.x.id, r.until || r.bookedUntil) }))
        .sort((a, b) => (b.x.id === nextTechId ? 1 : 0) - (a.x.id === nextTechId ? 1 : 0) || ((a.until || a.bookedUntil) ? 1 : 0) - ((b.until || b.bookedUntil) ? 1 : 0))
    : []
  const todays = started.filter(a => !a.previous)
  const previousList = started.filter(a => a.previous)
  const shown = progTab === 'previous' ? previousList : todays
  const showInProgress = !slot && step === 'home' && (started.length > 0 || String(data.settings.use_appointments) !== 'false')
  const canUndo = !slot && step === 'home' && lastSale && undoLeft > 0

  return (
    <div className={`checkout-fit flex flex-col gap-4 ${slot ? 'lg:h-full' : 'lg:h-[calc(100dvh-6rem)]'}`}>
      {notice && (
        <div className="flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-4 text-xl font-semibold text-amber-900">
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label={t.wk_ok} className="w-12 h-12 rounded-xl flex items-center justify-center hover:bg-amber-100 active:bg-amber-100"><X size={26} /></button>
        </div>
      )}
      {cart.appointmentId && !cart.inProgress && step === 'home' && (
        <div className="flex items-center gap-3 rounded-2xl bg-pink-50 border-2 border-pink-200 px-5 py-3 text-xl font-semibold text-pink-900">
          <span className="flex-1">{t.wk_fromCalendar}</span>
          {atLeast(role, 'manager') && (
            <Link to={`/slips/new?appointment=${cart.appointmentId}`} className="rounded-xl border-2 border-pink-300 bg-white px-4 py-2 text-lg font-semibold hover:bg-pink-100">{t.wk_fullForm}</Link>
          )}
        </div>
      )}
      <div className="flex items-center gap-5 flex-wrap">
        {(step !== 'home' || cat) && (
          <button type="button" onClick={step === 'pay' || step === 'collector' ? () => { if (step === 'pay' && payBack.current?.()) return; setPayCart(null); setCollector(null); dropGift(); backToTech() } : step === 'home' ? () => setCat(null) : step === 'pickTech' ? () => { setDraft(null); setStep('home') } : backToTech} className={`${bigBtn} flex items-center gap-2`}>
            <ArrowLeft size={28} /> {t.wk_back}
          </button>
        )}
        <h1 className="flex-1 text-2xl short:text-xl font-bold text-gray-900">{title}</h1>
        {slot && (
          <>
            <span className="rounded-xl bg-pink-50 border-2 border-pink-200 px-4 py-2 text-lg font-bold text-pink-900">
              {whenText(slot.date, slot.startMin)} · {data.techs.find(x => x.id === slot.techId)?.name}
            </span>
            {onDetailed && (
              <button type="button" onClick={onDetailed} title={t.cal_fullFormT}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-600 hover:bg-gray-50">{t.cal_fullForm}</button>
            )}
            <button type="button" onClick={onClose} aria-label={t.wk_cancel} className="min-h-12 rounded-xl border-2 border-gray-300 bg-white px-4 text-lg font-semibold text-gray-700 flex items-center gap-2 hover:bg-gray-100 active:bg-gray-100"><X size={22} /> {t.wk_cancel}</button>
          </>
        )}
        {showInProgress && (
          <button type="button" onClick={() => setStep('inProgress')}
            className="min-h-11 rounded-xl border-2 border-pink-300 bg-pink-50 px-3 text-base font-bold text-pink-900 flex items-center gap-1.5 hover:bg-pink-100 active:bg-pink-100">
            <Users size={20} /> {t.wk_inProgress}
            {todays.length > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-pink-600 text-white text-sm flex items-center justify-center">{todays.length}</span>}
            {previousList.length > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-yellow-400 text-yellow-950 text-sm flex items-center justify-center" title={t.wk_tabPrevious}>{previousList.length}</span>}
          </button>
        )}
        {giftOn && !slot && step === 'home' && cart.lines.length === 0 && !cart.appointmentId && (
          <button type="button" onClick={() => setStep('giftSale')}
            className="min-h-11 rounded-xl border-2 border-purple-300 bg-purple-50 px-3 text-base font-bold text-purple-900 flex items-center gap-1.5 hover:bg-purple-100 active:bg-purple-100">
            <Gift size={20} /> {t.gs_sell}
          </button>
        )}
        {canUndo && (
          <button type="button" onClick={() => setStep('undo')}
            className="min-h-11 rounded-xl border-2 border-amber-400 bg-amber-50 px-3 text-base font-bold text-amber-900 flex items-center gap-1.5 hover:bg-amber-100 active:bg-amber-100">
            <Undo2 size={20} /> {t.wk_undoSale}
            <span className="text-sm font-semibold">({fill(t.wk_minLeft, { n: Math.max(1, Math.ceil(undoLeft / 60000)) })})</span>
          </button>
        )}
        <ViewSwitch view={view} onChange={setView} />
      </div>

      <div className={`grid gap-4 lg:gap-5 ${cartColsClass(view)} lg:flex-1 lg:min-h-0 lg:grid-rows-[minmax(0,1fr)]`}>
        <section className="lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          {step === 'pickTech' && draft && (
            pickable.length === 0
              ? <p className="text-xl text-gray-500">{t.wk_noTechs}</p>
              : <div className={gridClass(view)}>
                {String(data.settings.flexible_any) === 'true' && pickable.length > 1 && (
                  <button type="button" onClick={pickAnyTech}
                    className="rounded-2xl border-2 border-indigo-300 bg-indigo-50 px-5 py-4 text-left hover:bg-indigo-100 active:bg-indigo-100 flex flex-col justify-center gap-1 min-h-24">
                    <span className="text-2xl font-bold text-indigo-900">{t.wk_anyTile}</span>
                    <span className="text-base font-medium text-indigo-700">{t.wk_anyTileSub}</span>
                  </button>
                )}
                {!slot && String(data.settings.use_appointments) !== 'false' && (
                  <button type="button" onClick={() => setCalPick(true)}
                    className="rounded-2xl border-2 border-pink-400 bg-pink-50 px-5 py-4 text-left hover:bg-pink-100 active:bg-pink-100 flex flex-col justify-center gap-1 min-h-24">
                    <span className="text-2xl font-bold text-pink-900">{t.wk_pickCalendar}</span>
                    <span className="text-base font-medium text-pink-700">{t.wk_pickCalendarSub}</span>
                  </button>
                )}
                {pickable.map(({ x, until, bookedUntil, slot }) => (
                  <TechTile key={x.id} view={view} tech={x} slot={slot} note={until ? fill(t.wk_busyTill, { time: timeOf(until) }) : bookedUntil ? fill(t.wk_bookedTill, { time: timeOf(bookedUntil) }) : null} next={x.id === nextTechId ? t.wk_nextTurn : null} onClick={() => pickTech(x)} />
                ))}</div>
          )}

          {step === 'giftSale' && (
            <GiftSaleStep view={view} onCancel={backToTech}
              onDone={g => { const c = { ...emptyCart(), giftSale: g }; setCart(c); setPayCart(c); setCollector(null); setStep(giftPin ? 'collector' : 'pay') }} />
          )}

          {step === 'collector' && (
            <PinStep view={view} onCancel={() => { setPayCart(null); setCollector(null); dropGift(); backToTech() }} onOk={x => { setCollector({ id: x.id, name: x.name }); setStep('pay') }} />
          )}


          {step === 'home' && mains.length > 0 && (
            <div className="relative mb-4">
              <Search size={26} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t.wk_searchPh} aria-label={t.wk_searchPh}
                autoComplete="off" enterKeyHint="search"
                className="w-full min-h-14 rounded-2xl border-2 border-gray-300 bg-white pl-14 pr-14 text-xl focus:outline-none focus:border-pink-500" />
              {query && <button type="button" onClick={() => setQuery('')} aria-label={t.wk_searchClear} className="absolute right-2 top-1/2 -translate-y-1/2 p-2.5 rounded-xl text-gray-500 hover:bg-gray-100"><X size={24} /></button>}
            </div>
          )}
          {step === 'home' && (mains.length === 0
            ? <p className="text-xl text-gray-500">{t.wk_noServices}</p>
            : query.trim()
              ? (() => {
                const found = searchServices(mains, query, svcName)
                if (!found.length) return <p className="text-xl text-gray-500">{fill(t.wk_searchNone, { q: query.trim() })}</p>
                return (
                  <div className={gridClass(view)}>
                    {found.map(s => {
                      const clash = data.resolver.clashWith(s, cartMains)
                      return <ServiceTile key={s.id} view={view} service={s} name={svcName(s)} onClick={() => { setQuery(''); pickService(s) }}
                        state={clash ? 'blocked' : 'normal'} hint={clash ? fill(t.wk_cantCombine, { name: svcName(clash) }) : undefined} />
                    })}
                  </div>
                )
              })()
            : !cat
              ? (
                <div className="flex flex-col gap-4">
                  <p className="text-xl font-semibold text-gray-500">{t.wk_pickCategory}</p>
                  <div className={view === 'list' ? 'grid gap-2 grid-cols-1' : view === 'small' ? 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]' : 'grid gap-4 grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]'}>
                    {[...new Set(mains.map(s => s.category))].map(c => {
                      const n = mains.filter(s => s.category === c).length
                      return (
                        <button key={c} type="button" onClick={() => setCat(c)}
                          className={`${view === 'list' ? 'min-h-16 px-4 py-2 flex-row justify-between gap-3 text-left rounded-2xl' : view === 'small' ? 'min-h-20 p-2 flex-col rounded-2xl' : 'min-h-32 p-4 flex-col rounded-3xl'} border-2 border-pink-200 bg-pink-50 flex items-center justify-center gap-1 text-center select-none hover:bg-pink-100 hover:border-pink-400 active:bg-pink-100 active:border-pink-400`}>
                          <span className={`${view === 'small' ? 'text-lg' : 'text-2xl'} font-bold text-gray-900 leading-tight`}>{breakable(c)}</span>
                          <span className={`${view === 'small' ? 'text-sm' : 'text-lg'} text-pink-700`}>{fill(t.wk_serviceCount, { n })}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
              : (
                <div className={gridClass(view)}>
                  {mains.filter(s => s.category === cat).map(s => {
                    const clash = data.resolver.clashWith(s, cartMains)
                    return <ServiceTile key={s.id} view={view} service={s} name={svcName(s)} onClick={() => pickService(s)}
                      state={clash ? 'blocked' : 'normal'} hint={clash ? fill(t.wk_cantCombine, { name: svcName(clash) }) : undefined} />
                  })}
                </div>
              ))}

          {step === 'addons' && draft && (
            <div className="flex flex-col gap-5">
              <div className={gridClass(view)}>
                {data.resolver.addonsFor(draft.main).map(a => {
                  const on = draft.addons.some(x => x.id === a.id)
                  return <ServiceTile key={a.id} view={view} service={a} name={svcName(a)} state={on ? 'picked' : 'normal'}
                    onClick={() => setDraft(d => ({ ...d, addons: on ? d.addons.filter(x => x.id !== a.id) : [...d.addons, a] }))} />
                })}
              </div>
              <div className="sticky bottom-0 z-10 -mb-1 bg-gradient-to-t from-gray-50 from-70% to-transparent pt-4 pb-1">
                <button type="button" onClick={() => proceed(draft)}
                  className="w-full min-h-16 rounded-2xl bg-green-600 text-white text-2xl font-bold shadow-lg hover:bg-green-700 active:bg-green-700">
                  {draft.addons.length ? t.wk_done : t.wk_noAddons}
                </button>
              </div>
            </div>
          )}

          {step === 'price' && priceFor && (
            <PriceStep view={view} key={priceFor.id} service={priceFor} onCancel={backToTech} onPrice={p => proceed({ ...draft, prices: { ...draft.prices, [priceFor.id]: p } })} />
          )}

          {step === 'code' && (
            <CodeStep view={view} codeSet={codeSet} onCancel={backToTech} onOk={() => { setUnlocked(true); setStep(after ?? 'tech') }} />
          )}

          {step === 'pickLine' && (
            <div className={gridClass(view)}>
              {cart.lines.map(l => (
                <button key={l.id} type="button" onClick={() => { setEditLine(l); setStep('linePrice') }}
                  className={`${b.lineTile} rounded-3xl border-2 border-gray-200 bg-white text-left hover:bg-pink-50 hover:border-pink-400 active:bg-pink-50`}>
                  <span className={`block ${b.lineName} font-bold text-gray-900`}>{svcName(svcOf(l.serviceId))}</span>
                  <span className={`block ${b.lineSub} text-gray-500`}>{data.techs.find(x => x.id === l.techId)?.name}</span>
                  <span className={`block ${b.lineName} font-semibold text-pink-700`}>{fmt(l.price)}</span>
                </button>
              ))}
            </div>
          )}

          {step === 'linePrice' && editLine && (
            <PriceStep view={view} key={editLine.id} service={{ ...svcOf(editLine.serviceId), quick_prices: [] }}
              title={fill(t.wk_newPrice, { name: svcName(svcOf(editLine.serviceId)) })}
              onCancel={backToTech} onPrice={p => { setCart(c => setLinePrice(c, editLine.id, p)); backToTech() }} />
          )}

          {step === 'discount' && (
            <DiscountStep view={view} presets={data.presets} subtotal={subtotalOf(cart)} current={cart.discount} onCancel={backToTech}
              onApply={d => { setCart(c => setDiscount(c, d)); backToTech() }} />
          )}

          {promoOpen && <PromoPicker promos={deskPromos} cart={cart} services={data.services} onClose={() => setPromoOpen(false)} onPick={p => { setCart(c => setPromo(c, p)); setPromoOpen(false) }} />}
          {infoOpen && cart.client && <ClientInfo client={cart.client} onClose={() => setInfoOpen(false)}
            onAddPhone={() => { setCart(c => setClient(c, { ...c.client, phone: '', created: true })); setInfoOpen(false); setResumePay(inPay); setReturnStep(step === 'slots' ? 'slots' : null); setStep('phone') }} />}
          {profileClient && <ClientProfile clientId={profileClient.id} onClose={() => setProfileClient(null)} />}

          {step === 'name' && (
            <NameStep
              initial={cart.client?.created
                ? ((cart.client.name || '').replace(/\D/g, '') === (cart.client.phone || '').replace(/\D/g, '') ? '' : cart.client.name)
                : cart.customerName}
              onCancel={() => { setStartAfterName(false); setPendingBook(null); finishInfo() }}
              onPick={c => { const nc = setClient(cart, c); setCart(nc); if (cart.appointmentId) db.attachClientToAppointment(cart.appointmentId, c).catch(() => {}); if (bookInfoDone(nc, false)) return; finishInfo(); if (startAfterName) { setStartAfterName(false); pressStart(nc) } }}
              onSave={n => {
                // a client created on this sale: renaming changes that client, not a loose name
                let nc
                if (cart.client?.created) { db.updateClient(cart.client.id, { name: n }).catch(() => {}); nc = { ...cart, client: { ...cart.client, name: n } } }
                else nc = setCustomerName(cart, n)
                setCart(nc)
                if (cart.appointmentId && !cart.client) db.renameAppointmentCustomer(cart.appointmentId, n).catch(() => {})
                if (bookInfoDone(nc, false)) return
                finishInfo()
                if (startAfterName) { setStartAfterName(false); pressStart(nc) }
              }} />
          )}

          {step === 'inProgress' && (
            <div className="flex flex-col gap-5">
              <div className="flex gap-2">
                {[['today', t.wk_tabToday, false], ['previous', t.wk_tabPrevious, previousList.length > 0]].map(([k, label, warn]) => (
                  <button key={k} type="button" aria-pressed={progTab === k} onClick={() => setProgTab(k)}
                    className={`min-h-12 px-5 rounded-2xl border-2 text-lg font-bold flex items-center gap-2 ${progTab === k
                      ? (warn ? 'border-yellow-500 bg-yellow-300 text-yellow-950' : 'border-pink-600 bg-pink-600 text-white')
                      : (warn ? 'border-yellow-400 bg-yellow-100 text-yellow-900 hover:bg-yellow-200' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100')}`}>
                    {label}
                    {k === 'previous' && previousList.length > 0 && <span className="min-w-6 h-6 px-1.5 rounded-full bg-yellow-500 text-yellow-950 text-sm flex items-center justify-center">{previousList.length}</span>}
                  </button>
                ))}
              </div>
              {shown.length === 0
              ? <p className={`${b.hint} text-gray-500`}>{progTab === 'previous' ? t.wk_nonePrevious : t.wk_noneInProgress}</p>
              : (
                <div className="flex flex-col gap-5">
                  <p className={`${b.hint} text-gray-600`}>{progTab === 'previous' ? t.wk_previousHint : `${t.wk_inProgressHint}${shown.some(a => a.dueOnly) ? ` ${t.wk_dueHint}` : ''}${shown.some(a => a.soon) ? ` ${t.wk_soonHint}` : ''}`}</p>
                  {/* eslint-disable-next-line react-hooks/refs */}
                  {(() => {
                    const card = a => {
                      const items = (a.items ?? []).filter(i => i.active !== false)
                      const techNames = [...new Set(items.map(i => data.techs.find(x => x.id === i.tech_id)?.name).filter(Boolean))]
                      const first = items.map(i => i.start_at).sort()[0]
                      const sd = first ? utcToSalon(first) : null
                      return (
                        <div key={a.id} className={`${b.progCard} shrink-0 h-auto rounded-3xl border-2 bg-white block overflow-hidden ${cart.appointmentId === a.id ? 'border-pink-500 ring-4 ring-pink-200' : 'border-gray-200'}`}>
                          <button type="button" aria-pressed={cart.appointmentId === a.id}
                            onClick={() => selectStarted(a)}
                            className={`${b.progMain} w-full h-auto text-left flex flex-col hover:bg-pink-50 active:bg-pink-50 select-none ${cart.appointmentId === a.id ? 'bg-pink-50' : ''}`}>
                            <span className={`${b.progName} font-bold text-gray-900`}>{a.customer_name || t.wk_walkIn}</span>
                            {techNames.length > 0 && <span className={`${b.progSub} font-semibold text-pink-700`}>{techNames.join(', ')}</span>}
                            <span className={`${b.progSub} text-gray-700`}>{items.map(i => i.service_name).join(' · ')}</span>
                            {(() => {
                              // In service: how far through the booked time (service start -> now)
                              const p = serviceProgress(a, now)
                              if (!p) return null
                              return (
                                <span className="mt-1 flex flex-col gap-1">
                                  <span className={`${b.progSub} font-semibold ${p.over ? 'text-amber-700' : 'text-sky-700'}`}>{fill(t.wk_progressOf, { done: p.elapsedMin, total: p.totalMin })}</span>
                                  <span className="block h-2.5 w-full rounded-full bg-sky-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.pct)}>
                                    <span className={`block h-full rounded-full ${p.over ? 'bg-amber-500' : 'bg-sky-600'}`} style={{ width: `${p.pct}%` }} />
                                  </span>
                                </span>
                              )
                            })()}
                            {sd && <span className={`mt-auto ${b.progSub} text-gray-500`}>{fill(a.soon ? t.wk_startsAtSoon : a.dueOnly ? t.wk_bookedAt : t.wk_startedAt, { time: `${sd.date === torontoToday() ? '' : sd.date + ' '}${formatMinutes(sd.minutes)}` })}</span>}
                          </button>
                          {(() => {
                            // One big button for the next step; everything else lives under "..." (Edit, View client, No-show, Cancel service)
                            const stage = a.previous ? 'previous' : visitStage(a, now)
                            const fin = a.previous ? [] : runningTechs(a, now)
                            const noShow = a.previous || (a.dueOnly && !a.arrived_at && !a.service_started_at)
                            const open = menuFor === a.id
                            const big = `${b.progCancel} w-full px-3 flex items-center justify-center gap-2 text-center leading-tight font-bold rounded-2xl`
                            const mains = []
                            if (stage === 'expected') mains.push([t.wk_arrived, Clock, 'bg-amber-100 text-amber-900 hover:bg-amber-200', () => setArriveFor({ appt: a, kind: 'arrive', time: formatMinutes24(salonNowMinutes()) })])
                            else if (stage === 'waiting') mains.push([t.wk_startBtn, Play, 'bg-sky-600 text-white hover:bg-sky-700', () => setArriveFor({ appt: a, kind: 'start', time: formatMinutes24(salonNowMinutes()) })])
                            else if (stage === 'working' && fin.length > 0) for (const r of fin) mains.push([fill(t.wk_techFinished, { name: data.techs.find(x => x.id === r.techId)?.name ?? '' }), CheckCircle2, 'bg-green-600 text-white hover:bg-green-700', () => techFinished(a, r.techId)])
                            else mains.push([t.wk_pay, Banknote, 'bg-green-600 text-white hover:bg-green-700', () => payStarted(a)]) // ready to pay (or nothing left to finish)
                            const item = 'min-h-12 px-4 flex items-center gap-3 text-left text-lg font-semibold hover:bg-gray-100 active:bg-gray-100'
                            return (
                              <div className="p-2 flex flex-col gap-2 border-t-2 border-gray-100">
                                <div className="flex items-stretch gap-2">
                                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                                    {mains.map(([label, Icon, cls, go]) => (
                                      <button key={label} type="button" onClick={() => go()} className={`${big} ${cls}`}><Icon size={22} className="shrink-0" /> {label}</button>
                                    ))}
                                  </div>
                                  <button type="button" aria-label={t.wk_more} aria-expanded={open} onClick={() => setMenuFor(open ? null : a.id)}
                                    className={`${b.progCancel} shrink-0 w-14 rounded-2xl border-2 border-gray-200 flex items-center justify-center text-gray-700 hover:bg-gray-100 ${open ? 'bg-gray-100' : 'bg-white'}`}><MoreHorizontal size={24} /></button>
                                </div>
                                {open && (
                                  <div className="rounded-2xl border-2 border-gray-200 bg-white flex flex-col divide-y divide-gray-100 overflow-hidden">
                                    {!a.previous && stage === 'expected' && <button type="button" className={item} onClick={() => { setMenuFor(null); setArriveFor({ appt: a, kind: 'start', time: formatMinutes24(salonNowMinutes()) }) }}><Play size={20} className="shrink-0" /> {t.wk_startBtn}</button>}
                                    <button type="button" className={item} onClick={() => { setMenuFor(null); editStarted(a) }}><Pencil size={20} className="shrink-0" /> {t.wk_editService}</button>
                                    {a.client_id && <button type="button" className={`${item} text-pink-700`} onClick={() => { setMenuFor(null); setProfileClient({ id: a.client_id, name: a.customer_name }) }}><UserRound size={20} className="shrink-0" /> {t.wk_viewProfile}</button>}
                                    {noShow && <button type="button" className={item} onClick={() => { setMenuFor(null); markNoShow(a) }}><X size={20} className="shrink-0" /> {t.wk_noShow}</button>}
                                    <button type="button" className={`${item} text-red-700`} onClick={() => { setMenuFor(null); setVoidCtx({ kind: 'cancel', appt: a }); setStep('void') }}><X size={20} className="shrink-0" /> {t.wk_cancelService}</button>
                                  </div>
                                )}
                              </div>
                            )
                          })()}
                        </div>
                      )
                    }
                    // Today: grouped by stage so the whole board reads at a glance; earlier days stay one list
                    const dots = { expected: 'bg-gray-400', waiting: 'bg-amber-500', working: 'bg-sky-600', ready: 'bg-green-600' }
                    const sections = VISIT_STAGES.map(s => [s, shown.filter(a => visitStage(a, now) === s)])
                    if (progTab === 'previous') return <div className={b.progGrid}>{shown.map(card)}</div>
                    // A board: one vertical column per stage, side by side (as many as fit; they wrap on a narrow screen)
                    return (
                      <div className="grid gap-4 items-start grid-cols-[repeat(auto-fit,minmax(17rem,1fr))]">
                        {sections.map(([stage, list]) => (
                          <div key={stage} className="flex flex-col gap-3 rounded-3xl bg-gray-100 p-3 min-h-40 shrink-0">
                            <div className="flex items-center gap-2.5 px-1">
                              <span className={`w-3.5 h-3.5 rounded-full shrink-0 ${dots[stage]}`} />
                              <h3 className={`${b.progName} font-bold text-gray-900 min-w-0`}>{t[`wk_stage_${stage}`]}</h3>
                              <span className="ml-auto min-w-7 h-7 px-2 rounded-full bg-white text-gray-800 text-base font-bold flex items-center justify-center">{list.length}</span>
                            </div>
                            {list.length === 0 ? <p className="text-center text-gray-400 py-6">{t.wk_stage_none}</p> : list.map(card)}
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                </div>
              )}
            </div>
          )}

          {step === 'slots' && <SlotsStep view={view} cart={cart} data={data} refreshKey={slotsKey} onPick={askBook}
            any={bookAny || anyPicked} onAny={String(data.settings.flexible_any) === 'true' ? setBookAny : null} />}

          {step === 'referrer' && cart.client && (
            <ReferrerStep view={view} clientId={cart.client.id} bonus={referralBonus}
              onCancel={() => setStep('home')} onDone={name => { setReferrer({ id: cart.client.id, name }); toast(t.wk_referSaved.replace('{name}', name)); setStep('home') }} />
          )}

          {step === 'phone' && (
            <PhoneStep view={view} defaultName={cart.customerName} editing={cart.client?.created ? cart.client : null} onCancel={() => { setStartAfterName(false); setPendingBook(null); finishInfo() }}
              onSkip={allowSkip && (pendingBook || startAfterName) ? () => { if (!bookInfoDone(cart, true)) { setStartAfterName(false); finishInfo(); startService(cart) } } : null}
              onPick={c => { const nc = setClient(cart, c); setCart(nc); if (cart.appointmentId) db.attachClientToAppointment(cart.appointmentId, c).catch(() => {}); if (bookInfoDone(cart, true)) return; finishInfo(); if (startAfterName) { setStartAfterName(false); startService(nc) } }} />
          )}

          {step === 'undo' && lastSale && (
            <div className={`mx-auto max-w-lg flex flex-col ${z.gap} text-center`}>
              {undoLeft > 0 ? (
                <>
                  <p className={`${b.saveTitle} font-bold text-gray-900`}>{fill(t.wk_undoConfirm, { amount: fmt(lastSale.total) })}</p>
                  <p className={`${b.hint} text-gray-600`}>{t.wk_undoHint}</p>
                  <div className="grid grid-cols-2 gap-4">
                    <button type="button" onClick={backToTech} className={bigBtn}>{t.wk_no}</button>
                    <button type="button" onClick={() => { setVoidCtx({ kind: 'undo' }); setStep('void') }}
                      className={`${z.btn} rounded-2xl bg-red-600 text-white font-bold hover:bg-red-700 active:bg-red-700`}>{t.wk_yesUndo}</button>
                  </div>
                </>
              ) : (
                <>
                  <p className={`${b.note} font-bold text-gray-900`}>{t.wk_undoTooLate}</p>
                  <button type="button" onClick={backToTech} className={bigBtn}>{t.wk_ok}</button>
                </>
              )}
            </div>
          )}

          {step === 'void' && voidCtx && (
            <VoidFlow
              view={view}
              title={voidCtx.kind === 'cancel' ? fill(t.wk_cancelServiceTitle, { name: voidCtx.appt.customer_name || t.wk_walkIn }) : t.wk_undoSale}
              needCode={voidCtx.kind === 'cancel' || undoNeedsCode(lastSale?.at ?? 0, clockNow())}
              codeSet={voidCodeSet}
              onCancel={() => { const k = voidCtx.kind; setVoidCtx(null); if (k === 'cancel') setStep('inProgress'); else backToTech() }}
              onDone={reason => (voidCtx.kind === 'cancel' ? cancelStarted(voidCtx.appt, reason) : undo(reason))} />
          )}

          {step === 'pay' && (
            <PayScreen registerBack={fn => { payBack.current = fn }} view={view} cart={payCart ?? cart} techs={data.techs} services={data.services} settings={data.settings} taxRate={taxRate} collector={collector} inviteClientId={emailQueued}
              onSaved={(slip, total) => {
                setLastSale({ slipId: slip?.id, at: Date.now(), total, cart: payCart ?? cart })
                setNow(Date.now())
                setCart(emptyCart()); setUnlocked(false); setCollector(null)
              }}
              onNewCustomer={() => { newCustomer(); setStep('inProgress') }} onPreview={setPaySale} />
          )}
        </section>

        <CartPanel bookSlot={!!slot} view={view} cart={payCart ?? cart} techs={data.techs} services={data.services} taxRate={taxRate} locked={inPay} allowEdits={inPay} paySale={paySale} hideTotals={payPins && !collector}
          onRemove={id => setCart(c => removeGroup(c, id))} onPay={() => { setPayCart(cart); setCollector(null); setStep(payPins ? 'collector' : 'pay') }} onStartOver={newCustomer}
          onPrice={() => { setResumePay(inPay); needsCode('pickLine') }} onDiscount={() => { setResumePay(inPay); needsCode('discount') }} onPhone={() => { if (cart.client && !cart.client.created) return setInfoOpen(true); setResumePay(inPay); setReturnStep(step === 'slots' ? 'slots' : null); setStep('phone') }} onName={() => { if (cart.client && !cart.client.created) return setInfoOpen(true); setResumePay(inPay); setReturnStep(step === 'slots' ? 'slots' : null); setStep('name') }} onRemoveName={() => setCart(c => setCustomerName(c, ''))}
          onRemoveClient={() => setCart(c => setClient(c, null))}
          onEmail={() => setEmailFor(true)}
          referralOn={referralOn} referrer={referrer.id === cart.client?.id ? referrer.name : ''} onReferrer={() => setStep('referrer')}
          promoCount={deskPromos.length} onPromo={() => setPromoOpen(true)} onRemovePromo={() => setCart(c => setPromo(c, null))}
          onStart={(slot || String(data.settings.use_appointments) !== 'false') && !startBusy ? () => pressStart() : null}
          onBookTime={String(data.settings.use_appointments) !== 'false' ? () => setStep('slots') : null} />

        {calPick && draft && createPortal(
          <BigWindow>
            <Calendar pick={{ serviceIds: [draft.main.id], onPick: pickFromCalendar, onClose: () => setCalPick(false) }} />
          </BigWindow>, document.querySelector('[data-app-shell]') ?? document.body)}

        {askReq && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              <p className="text-3xl font-bold text-gray-900">{fill(t.wk_askRequested, { name: askReq.name })}</p>
              <button type="button" onClick={() => choose(askReq, true)}
                className="min-h-16 rounded-2xl bg-green-600 text-white text-2xl font-bold hover:bg-green-700 active:bg-green-700">{fill(t.wk_reqYes, { name: askReq.name })}</button>
              <button type="button" onClick={() => choose(askReq, false)}
                className="min-h-16 rounded-2xl border-2 border-gray-300 bg-white text-2xl font-semibold text-gray-700 hover:bg-gray-100 active:bg-gray-100">{t.wk_reqNo}</button>
              <button type="button" onClick={() => setAskReq(null)} className="min-h-12 text-lg font-semibold text-gray-500 hover:text-gray-800">{t.wk_back}</button>
            </div>
          </div>
        )}

        {bookPrompt && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              <p className="text-3xl font-bold text-gray-900">{fill(t.wk_bookConfirm, { name: nameOf(cart), when: whenText(bookPrompt.date, bookPrompt.min) })}</p>
              <p className="text-xl text-gray-600">{[...new Set(cart.lines.map(l => data.techs.find(x => x.id === l.techId)?.name).filter(Boolean))].join(', ')} · {cart.lines.filter(l => !l.parentId).map(l => svcName(svcOf(l.serviceId))).join(', ')}</p>
              <div className="grid grid-cols-2 gap-4">
                <button type="button" disabled={startBusy} onClick={() => setBookPrompt(null)} className={bigBtn}>{t.wk_cancel}</button>
                <button type="button" disabled={startBusy} onClick={commitBook}
                  className="min-h-16 rounded-2xl bg-green-600 text-white text-2xl font-bold disabled:opacity-40 hover:bg-green-700 active:bg-green-700">{t.wk_bookYes}</button>
              </div>
            </div>
          </div>
        )}

        {confirmBox && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              <p className="text-3xl font-bold text-gray-900">{confirmBox.message}</p>
              <div className="grid grid-cols-2 gap-4">
                <button type="button" onClick={() => setConfirmBox(null)} className={bigBtn}>{t.wk_cancel}</button>
                <button type="button" onClick={() => { const y = confirmBox.onYes; setConfirmBox(null); y() }}
                  className="min-h-16 rounded-2xl bg-pink-600 text-white text-2xl font-bold hover:bg-pink-700 active:bg-pink-700">{t.wk_yesContinue}</button>
              </div>
            </div>
          </div>
        )}

        {splitOffer && (
          <SplitServiceDialog offer apptId={splitOffer.apptId} guestIndex={splitOffer.guestIndex}
            onClose={() => setSplitOffer(null)}
            onDone={() => { setSplitOffer(null); db.getStartedAppointments(pinId).then(a => { setStarted(a); setNow(Date.now()) }).catch(() => {}) }} />
        )}

        {arriveFor && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              <p className="text-3xl font-bold text-gray-900">{fill(arriveFor.kind === 'arrive' ? t.wk_arriveTitle : t.wk_startTitle, { name: arriveFor.appt.customer_name || t.wk_walkIn })}</p>
              <p className="text-2xl text-gray-600">{arriveFor.kind === 'arrive' ? t.wk_arriveHint : t.wk_startHint}</p>
              <button type="button" onClick={() => markStage(arriveFor.appt, arriveFor.kind, null)}
                className="min-h-16 rounded-2xl bg-pink-600 text-white text-2xl font-bold hover:bg-pink-700 active:bg-pink-700">{t.wk_nowBtn}</button>
              <div className="flex items-center gap-3">
                <input type="time" value={arriveFor.time} onChange={e => setArriveFor(x => ({ ...x, time: e.target.value }))}
                  className="flex-1 min-h-16 rounded-2xl border-2 border-gray-300 px-4 text-3xl font-semibold" />
                <button type="button" disabled={!arriveFor.time} onClick={() => markStage(arriveFor.appt, arriveFor.kind, arriveFor.time)}
                  className="min-h-16 rounded-2xl border-2 border-pink-300 bg-pink-50 px-6 text-2xl font-bold text-pink-900 disabled:opacity-40 hover:bg-pink-100">{t.wk_saveTime}</button>
              </div>
              <button type="button" onClick={() => setArriveFor(null)} className={bigBtn}>{t.wk_cancel}</button>
            </div>
          </div>
        )}

        {emailFor && cart.client && <EmailStep clientId={cart.client.id} name={cart.client.name} onSaved={() => setEmailQueued(cart.client.id)} onClose={() => setEmailFor(false)} />}

        {nameAsk && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              <p className="text-3xl font-bold text-gray-900">{nameAsk === 'phone' ? t.wk_phoneAskTitle : t.wk_nameAskTitle}</p>
              <p className="text-2xl text-gray-600">{nameAsk === 'phone' ? t.wk_phoneAskHint : t.wk_nameAskHint}</p>
              <div className="grid grid-cols-2 gap-4">
                <button type="button" onClick={() => { const phone = nameAsk === 'phone'; setNameAsk(false); if (phone) startService(); else pressStart(cartNow, true) }} className={bigBtn}>{nameAsk === 'phone' ? t.wk_phoneAskSkip : t.wk_nameAskSkip}</button>
                <button type="button" onClick={() => { const phone = nameAsk === 'phone'; setNameAsk(false); setStartAfterName(true); setReturnStep(null); setStep(phone ? 'phone' : 'name') }}
                  className="min-h-16 rounded-2xl bg-pink-600 text-white text-2xl font-bold hover:bg-pink-700 active:bg-pink-700">{nameAsk === 'phone' ? t.wk_addPhone : t.wk_addName}</button>
              </div>
            </div>
          </div>
        )}

        {startPrompt && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-6">
            <div className="w-full max-w-xl rounded-3xl bg-white p-8 shadow-2xl flex flex-col gap-5">
              {startPrompt.unavailable?.map(c => <p key={`u${c.techId}`} className="text-3xl font-bold text-gray-900">{unavailableLine(c)}</p>)}
              {startPrompt.conflicts.length
                ? startPrompt.conflicts.map(c => <p key={c.techId} className="text-3xl font-bold text-gray-900">{conflictLine(c)}</p>)
                : !startPrompt.unavailable?.length && <p className="text-3xl font-bold text-gray-900">{t.cal_overlapMsg}</p>}
              <p className="text-2xl text-gray-600">{startPrompt.unavailable?.length ? t.wk_startAnyway : t.wk_sureContinue}</p>
              <div className="grid grid-cols-2 gap-4">
                <button type="button" disabled={startBusy} onClick={switchTech}
                  className="col-span-2 min-h-16 rounded-2xl border-2 border-pink-300 bg-pink-50 text-pink-900 text-2xl font-bold disabled:opacity-40 hover:bg-pink-100 active:bg-pink-100">{t.wk_switchTech}</button>
                <button type="button" disabled={startBusy} onClick={() => setStartPrompt(null)} className={bigBtn}>{t.wk_cancel}</button>
                <button type="button" disabled={startBusy} onClick={() => commitStart(startPrompt.plan, startPrompt.today, startPrompt.conflicts.length > 0 || !startPrompt.unavailable?.length, startPrompt.cart)}
                  className="min-h-16 rounded-2xl bg-pink-600 text-white text-2xl font-bold disabled:opacity-40 hover:bg-pink-700 active:bg-pink-700">{t.wk_yesContinue}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
