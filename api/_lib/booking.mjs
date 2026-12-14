// ─────────────────────────────────────────────────────────────────────────────
// Public booking API — the ONLY way the customer booking page touches data.
// Uses the service role, so every input is validated here and responses only
// contain what a customer is allowed to see.
//
// POST /api/booking  { action, ... }
//   config                      → salon name, rules, bookable services + techs
//   availability                → free start times for a date range
//   book                        → create an online booking
//   lookup                      → find bookings by phone + last name, or by booking ID
//   cancel / reschedule-availability / reschedule  (by manage token)
//   request-change              → message to the salon when online changes are closed
//   account-create / account-login / account-me / account-logout  (client accounts, migration 031)
//   account-update / account-password  (preferred techs, marketing consent, password; 032)
//   invite-info / account-join / unsubscribe  (account invites + unsubscribe links; 041)
//   legal  (Privacy Policy / Terms, utils/legal.mjs)
// ─────────────────────────────────────────────────────────────────────────────
import { addDays, salonToUtc, utcToSalon, techColor, formatTime, fromMinutes } from '../../client/src/utils/schedule.mjs'
import { buildIcs } from '../../client/src/utils/icsFile.mjs'
import { nameCase, emailCase } from '../../client/src/utils/textCase.mjs'
import { buildDay, findStartTimes, assignAt } from '../../client/src/utils/availability.mjs'
import { summarizeDays } from '../../client/src/utils/dayLoad.mjs'
import { planMoves } from '../../client/src/utils/flexMove.mjs'
import { checkinMap, rotationOptionsOf, effectiveSuggestMode } from '../../client/src/utils/waitTime.mjs'
import { parseCategoryOrder, sortServices, isAddonCategory } from '../../client/src/utils/serviceOrder.mjs'
import { parseNotifyEmails } from '../../client/src/utils/notifyEmails.mjs'
import { parseEmailPrefs } from '../../client/src/utils/emailPrefs.mjs'
import { brandFromSettings } from '../../client/src/utils/branding.mjs'
import { normalizeGtmId } from '../../client/src/utils/tracking.mjs'
import { normalizePhone } from '../../client/src/utils/phone.mjs'
import { promoDiscount, codeUsable } from '../../client/src/utils/promo.mjs'
import { legalInfoFromSettings, legalDocument } from '../../client/src/utils/legal.mjs'
import { sendStaffNotification, sendClientEmail, emailConfigured } from './email.mjs'
import { randomUUID } from 'node:crypto'
import { newCode, newLinkToken, codeHash, cleanCode, codeEmail, resetEmail, verifyLinkEmail, VERIFY_LINK_HOURS, alertEmail, CODE_MINUTES, RESET_MINUTES, MAX_CODE_ATTEMPTS } from './accountEmail.mjs'
import { buildClientEmail, siteBaseUrl, salonLinks } from './clientEmail.mjs'
import { makeWaitlist } from './waitlist.mjs'
import {
  googleConfigured, newState, buildAuthUrl, redirectUri, stateCookie, clearStateCookie, readStateCookie, readIdToken, landingUrl, failUrl, GOOGLE_TOKEN_URL,
  cleanCtx, ctxCookie, clearCtxCookie, readCtxCookie,
} from './googleSignin.mjs'
import {
  hashPassword, verifyPassword, burnPasswordCheck, newSessionToken, hashToken, validSessionToken, normEmail, weakPasswordReason, isBreachedPassword,
  PASSWORD_MIN, SESSION_DAYS_REMEMBER, SESSION_HOURS_SHORT,
} from './clientAuth.mjs'

const MAX_LINES_PER_GUEST = 8
const MAX_RANGE_DAYS = 14
const BOOK_LIMIT = { max: 5, windowMin: 60 }      // bookings per device per hour
const LOOKUP_LIMIT = { max: 5, windowMin: 15 }    // wrong lookups per device per 15 min
const CHANGE_LIMIT = { max: 5, windowMin: 60 }    // change requests per device per hour
const CHANGE_MAX_CHARS = 500
const CHECKIN_LIMIT = { max: 12, windowMin: 15 }  // wrong self check-in tries per device per 15 min
const CHECKIN_EARLY_MIN = 60                     // self check-in opens this long before the booking
const LOGIN_LIMIT = { max: 8, windowMin: 15 }     // wrong passwords per device (and per email) per 15 min
const ACCOUNT_LIMIT = { max: 10, windowMin: 60 }  // account creations per device per hour
const EMAIL_SEND_LIMIT = { max: 5, windowMin: 60 } // verification / email-change codes per account per hour
const FORGOT_IP_LIMIT = { max: 6, windowMin: 60 }  // "forgot password" requests per device per hour
const FORGOT_EMAIL_LIMIT = { max: 3, windowMin: 60 } // ... and per email address per hour
const MAX_PREFERRED_TECHS = 3
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const TOKEN_RE = /^[a-f0-9]{64}$/
const CODE_RE = /^[A-HJKMNP-Z2-9]{8}$/   // booking ID (migration 029)
const ACTIVE_STATUSES = ['pending', 'booked', 'arrived', 'started']

class PublicError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code }
}

// ── Small helpers ───────────────────────────────────────────────────────────
const num = (v, d) => (v == null || v === '' || isNaN(Number(v)) ? d : Number(v))

function phoneDigits(p) { return String(p ?? '').replace(/\D/g, '').slice(-10) }


function normName(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
    .toLowerCase().replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim()
}

function clientIp(req) {
  const xf = req.headers['x-forwarded-for']
  const first = (Array.isArray(xf) ? xf[0] : xf || '').split(',')[0].trim()
  return first || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown'
}

function check(res, label) {
  if (res.error) throw new Error(`${label}: ${res.error.message}`)
  return res.data ?? []
}

function dateRange(from, to) {
  const out = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

// ── Rate limiting (stored in booking_rate_hits) ─────────────────────────────
async function overLimit(admin, key, { max, windowMin }) {
  const since = new Date(Date.now() - windowMin * 60000).toISOString()
  const { count } = await admin.from('booking_rate_hits')
    .select('id', { count: 'exact', head: true }).eq('key', key).gte('created_at', since)
  return (count ?? 0) >= max
}

/**
 * Is a staff member (receptionist, manager, owner) signed in to the staff app
 * in this browser? Then the anti-spam limits don't apply: the front desk books
 * for clients on the public page, and the owner tests it. Login / password
 * limits still apply to everyone. Result cached on the request.
 */
async function isStaff(admin, req) {
  if (req._isStaff !== undefined) return req._isStaff
  req._isStaff = false
  const token = String(req.headers['x-staff-token'] ?? '')
  if (token.length < 20) return false
  try {
    const { data: { user } } = await admin.auth.getUser(token)
    if (!user) return false
    const { data: p } = await admin.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
    req._isStaff = ['receptionist', 'manager', 'owner'].includes(p?.role)
  } catch { /* not staff */ }
  return req._isStaff
}

async function recordHit(admin, key) {
  await admin.from('booking_rate_hits').insert({ key })
  if (Math.random() < 0.05) {
    await admin.from('booking_rate_hits').delete().lt('created_at', new Date(Date.now() - 86400000).toISOString())
  }
}

// ── Loaders ─────────────────────────────────────────────────────────────────
async function loadSettings(admin) {
  const rows = check(await admin.from('app_settings').select('key, value'), 'settings')
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]))
  return {
    enabled: s.booking_enabled === 'true',
    salonName: s.salon_name || 'Nail Salon',
    interval: Math.max(5, num(s.booking_slot_interval_min, 15)),
    minNotice: Math.max(0, num(s.booking_min_notice_min, 0)),
    maxAdvance: Math.max(1, num(s.booking_max_advance_days, 60)),
    cutoffHours: Math.max(0, num(s.booking_cancel_cutoff_hours, 24)),
    // Owner switch (Online booking → rules): clients may cancel online any time before the visit starts,
    // so the slot reopens instantly instead of waiting for staff. Reschedules still follow the notice window.
    cancelAnytime: s.booking_cancel_anytime === 'true',
    // Owner switch (Online booking -> rules): "Any professional" bookings hold a time slot, not a person, and may be
    // moved to another free tech until the visit starts (client/src/utils/flexMove.mjs). Default OFF.
    flexAny: s.flexible_any === 'true',
    threshold: Math.max(0, num(s.booking_approval_threshold, 0)),
    maxGroup: Math.min(10, Math.max(1, num(s.booking_max_group_size, 4))),
    cleanup: Math.min(60, Math.max(0, num(s.booking_cleanup_min, 5))),
    // Admin → Nail techs → Staff recommendation: 'fair_share' (default) or 'wait_time'
    suggestMode: effectiveSuggestMode(s),
    rotation: rotationOptionsOf(s), // Admin → Settings → Turn rotation
    categoryOrder: parseCategoryOrder(s.booking_category_order),
    taxRate: Math.max(0, Math.min(1, num(s.tax_rate, 0))),
    notifyEmails: parseNotifyEmails(s.notify_emails),
    // Safe-by-default: anything other than the literal string 'false' (including
    // the key not existing yet on an older DB) means client emails stay blocked.
    clientEmailsBlocked: s.client_emails_disabled !== 'false',
    // Online-account security emails (verify, change email, forgot password, alerts): OFF unless the owner ticks it
    accountEmails: s.account_email_security === 'true',
    // "Continue with Google" for client accounts: owner switch (default OFF) AND the salon's Google keys
    googleSignin: s.google_signin === 'true',
    // Self check-in page /checkin (Online booking -> rules, default OFF)
    checkinOn: s.self_checkin_enabled === 'true',
    // Waitlist (Online booking -> rules, default OFF): "Notify me if a time opens" (migration 071, api/_lib/waitlist.mjs)
    waitlistOn: s.waitlist_enabled === 'true',
    waitlistOfferMin: Math.min(1440, Math.max(5, num(s.waitlist_offer_minutes, 15))),
    waitlistMaxOffers: Math.min(10, Math.max(1, num(s.waitlist_max_offers, 2))),
    // Loyalty balance on My Appointments (only while the salon's loyalty program is on)
    loyaltyOn: String(s.loyalty_enabled ?? '').toLowerCase() === 'true',
    referralBonus: String(s.loyalty_enabled ?? '').toLowerCase() === 'true' ? Math.max(0, parseInt(s.referral_bonus_credits, 10) || 0) : 0,
    loyaltyValue: Math.max(0, Number.parseFloat(s.loyalty_credit_value) || 0),
    loyaltySpend: Math.max(0, Number.parseFloat(s.loyalty_spend_threshold) || 0),
    loyaltyGoal: Math.max(0, Math.floor(Number(s.loyalty_reward_goal) || 0)),
    // Per-email switches (default all OFF) — utils/emailPrefs.mjs
    emailPrefs: parseEmailPrefs(s.email_prefs),
    // Shown in client emails (Admin → Settings → Client Confirmation Emails → Set up)
    address: String(s.salon_address ?? '').trim().slice(0, 200),
    mapsUrl: String(s.salon_maps_url ?? '').trim().slice(0, 500),
    // Salon phone (Settings -> Salon & payments), else the Privacy & terms contact phone
    phone: String(s.salon_phone || s.legal_contact_phone || '').trim().slice(0, 40),
    emailExtra: String(s.client_email_extra ?? '').slice(0, 20000),
    logoUrl: String(s.salon_logo_url ?? '').trim(),
    websiteUrl: String(s.salon_website_url ?? '').trim(),
    websiteLabel: String(s.salon_website_label ?? '').trim().slice(0, 80),
    // Colours, font and booking-page text (Admin → Branding, utils/branding.mjs)
    brand: brandFromSettings(s),
    // Booking conversion tracking (Settings → Online booking → Tracking); '' = off
    gtmId: normalizeGtmId(s.gtm_id),
    currency: /^[A-Z]{3}$/.test(String(s.currency ?? '')) ? String(s.currency) : 'CAD',
    // Privacy Policy / Terms (Settings → Privacy & terms, utils/legal.mjs)
    legal: legalInfoFromSettings(s),
  }
}

// Staff notification using this salon's settings. Never throws — but the
// caller must AWAIT it: on Vercel the function is frozen as soon as the
// response is sent, so an email still in flight at that moment is lost (this
// is why online cancel/reschedule emails never arrived).
async function notifyStaff(settings, type, { subject, text, replyTo }) {
  if (!settings.notifyEmails?.length || settings.emailPrefs?.[type] !== true) return
  await sendStaffNotification({ to: settings.notifyEmails, salonName: settings.salonName, subject, text, replyTo })
    .catch(() => {}) // sendStaffNotification already swallows its own errors; this is just a backstop
}

// Everything buildClientEmail needs about the salon, from loadSettings().
// Loyalty credits a booking will earn (floor(subtotal / spend), the same rule as at checkout) + the owner's reward goal.
// A booking can be used to create an online account until 30 days after the visit (and never once cancelled),
// so an old forwarded confirmation email can't be used to take over the account later.
const CLAIM_DAYS = 30
function claimable(appt) {
  if (!appt || ['cancelled', 'no_show'].includes(appt.status)) return false
  const starts = (appt.items ?? []).map(i => Date.parse(i.start_at)).filter(Number.isFinite)
  if (!starts.length) return true
  return Math.min(...starts) > Date.now() - CLAIM_DAYS * 86400000
}

// A booking is linked to an existing client by name + phone OR email, so a stranger who knows a client's
// name and phone could book with their own email. Creating an online account from a booking is therefore
// only allowed when the booking's email is the client's email on file (or the client had none).
export async function bookingEmailMatchesClient(admin, appt) {
  if (!appt?.client_id) return false
  const { data: c } = await admin.from('clients').select('email').eq('id', appt.client_id).maybeSingle()
  const onFile = normEmail(c?.email ?? '')
  // No email on file: fine for a brand-new client, not for one with visit history to protect
  if (!onFile) return !(await hasVisits(admin, appt.client_id))
  return onFile === normEmail(appt.customer_email ?? '')
}

// Any checked-out visit (a non-voided slip)
async function hasVisits(admin, clientId) {
  const { count } = await admin.from('slips').select('id', { count: 'exact', head: true }).eq('client_id', clientId).eq('is_voided', false)
  return (count ?? 0) > 0
}

export function claimFor(settings, summary) {
  if (!settings.loyaltyOn || !(settings.loyaltySpend > 0)) return { credits: 0, goalText: '' }
  const credits = Math.floor((Number(summary?.subtotal) || 0) / settings.loyaltySpend)
  const goal = settings.loyaltyGoal
  const goalText = goal > 0 && settings.loyaltyValue > 0 ? `Reach ${goal} credits for $${(goal * settings.loyaltyValue).toFixed(2).replace(/\.00$/, '')} off a visit.` : ''
  return { credits, goalText, value: settings.loyaltyValue, goal: goal > 0 ? goal : 0 }
}

function salonFor(settings) {
  return {
    name: settings.salonName, address: settings.address, mapsUrl: settings.mapsUrl, extraHtml: settings.emailExtra,
    logoUrl: settings.logoUrl, websiteUrl: settings.websiteUrl, websiteLabel: settings.websiteLabel,
    brandColor: settings.brand?.color || '', phone: settings.phone, cutoffHours: settings.cutoffHours,
  }
}

// Client email, gated by the owner's client_emails_disabled switch; reply-to
// is the salon's own first notify address (if any), so a client's reply
// reaches the salon rather than the shared platform sender. Never throws;
// AWAIT it before responding (see notifyStaff).
async function notifyClient(settings, type, email, { subject, text, html }) {
  if (settings.clientEmailsBlocked || !email || settings.emailPrefs?.[type] !== true) return
  await sendClientEmail({ to: email, salonName: settings.salonName, subject, text, html, replyTo: settings.notifyEmails?.[0] })
    .catch(() => {})
}

async function loadCatalog(admin) {
  const [svc, techs, ts, cats, offers, excls] = await Promise.all([
    admin.from('service_catalog').select('*'),
    admin.from('nail_techs').select('*'), // * so photo_url (042) is optional on older DBs
    admin.from('tech_services').select('tech_id, service_id'),
    admin.from('service_categories').select('*'),
    admin.from('main_category_addons').select('main_category_id, addon_category_id'),
    admin.from('main_category_addon_exclusions').select('main_category_id, addon_service_id'),
  ])
  const bookableTechs = check(techs, 'techs')
    .filter(t => t.is_active && t.bookable_online !== false)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
  const techIds = new Set(bookableTechs.map(t => t.id))
  const qualified = new Set(check(ts, 'tech_services').filter(r => techIds.has(r.tech_id)).map(r => `${r.tech_id}:${r.service_id}`))

  // A category's attributes drive add-on status, online visibility and the menu.
  const catByName = new Map(check(cats, 'service_categories').map(c => [c.name, c]))
  const isAddonSvc = s => (catByName.has(s.category) ? catByName.get(s.category).is_addon === true : isAddonCategory(s.category))
  const hiddenCat = s => catByName.get(s.category)?.hidden_online === true
  const hasTech = s => bookableTechs.some(t => qualified.has(`${t.id}:${s.id}`))
  // An add-on category marked also_main (migration 040) is offered both ways:
  // under mains as an add-on, and in the menu as a main (when a tech does it).
  const dualSvc = s => isAddonSvc(s) && catByName.get(s.category)?.also_main === true
  const isMainSvc = s => !isAddonSvc(s) || (dualSvc(s) && hasTech(s))

  // Add-ons are done by the main's tech, so they don't need their own tech_services row.
  const services = check(svc, 'services')
    .filter(s => s.is_active && s.bookable_online !== false && !hiddenCat(s))
    .filter(s => isAddonSvc(s) || hasTech(s))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  const serviceMap = new Map(services.map(s => [s.id, s]))
  const techMap = new Map(bookableTechs.map(t => [t.id, t]))

  // Which add-on categories each MAIN category offers, and which services it excludes.
  const offersByCat = new Map()      // main_category_id → Set(addon_category_id)
  for (const r of check(offers, 'main_category_addons')) {
    if (!offersByCat.has(r.main_category_id)) offersByCat.set(r.main_category_id, new Set())
    offersByCat.get(r.main_category_id).add(r.addon_category_id)
  }
  const exclByCat = new Map()        // main_category_id → Set(addon_service_id)
  for (const r of check(excls, 'main_category_addon_exclusions')) {
    if (!exclByCat.has(r.main_category_id)) exclByCat.set(r.main_category_id, new Set())
    exclByCat.get(r.main_category_id).add(r.addon_service_id)
  }
  const catSort = id => { for (const c of catByName.values()) if (c.id === id) return c.sort_order ?? 0; return 0 }

  // Ordered add-on service ids a main service offers = services in its category's
  // offered add-on categories, minus exclusions.
  function addonIdsFor(s) {
    const cat = catByName.get(s.category)
    if (!cat || !isMainSvc(s)) return []
    const offered = offersByCat.get(cat.id)
    if (!offered?.size) return []
    const excl = exclByCat.get(cat.id) ?? new Set()
    return services
      .filter(x => x.id !== s.id && isAddonSvc(x) && catByName.has(x.category) && offered.has(catByName.get(x.category).id) && !excl.has(x.id))
      .sort((a, b) => catSort(catByName.get(a.category).id) - catSort(catByName.get(b.category).id)
        || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
      .map(x => x.id)
  }

  /**
   * Is this line an add-on (rides on the previous line's tech, no tech_services
   * check)? Pure add-ons: yes whenever something comes before them. Pure mains:
   * never. Dual (also_main) services: as the client said (`asAddon`), else — for
   * reschedules, which carry no flag — when the previous line offers them.
   */
  function lineIsAddon(s, prev, asAddon) {
    if (!isAddonSvc(s)) return false
    if (!dualSvc(s)) return true
    if (!prev) return false
    if (typeof asAddon === 'boolean') return asAddon
    return addonIdsFor(prev).includes(s.id)
  }

  return { services, serviceMap, techs: bookableTechs, techMap, qualified, isAddon: isAddonSvc, isMain: isMainSvc, addonIdsFor, lineIsAddon }
}

/**
 * Shifts, busy minutes and commission per date per tech, for [from, to].
 * Commission (for "any professional" fair share) = commission on that day's
 * slips + expected commission (price × tech %) on bookings not checked out yet.
 */
async function loadRange(admin, catalog, from, to, excludeApptId = null, requestPct = 50) {
  const fromIso = salonToUtc(from, 0).toISOString()
  const toIso = salonToUtc(addDays(to, 1), 0).toISOString()
  const [patterns, overrides, timeOff, items, blocks, slips, checkins] = await Promise.all([
    admin.from('tech_shift_patterns').select('*'),
    admin.from('tech_shift_overrides').select('*').gte('date', from).lte('date', to),
    admin.from('time_off').select('*').lte('start_date', to).gte('end_date', from),
    // * so this still works before migration 058 adds `flexible`
    admin.from('appointment_items').select('*, appointment:appointments(status, slip_id)')
      .eq('active', true).lt('start_at', toIso).gt('end_at', fromIso),
    admin.from('blocked_times').select('tech_id, start_at, end_at').lt('start_at', toIso).gt('end_at', fromIso),
    // line items as * so this still works before migration 032 adds tech_requested
    admin.from('slips').select('id, date, created_at, is_voided, line_items:slip_line_items(*)')
      .gte('date', from).lte('date', to),
    // Staff check-ins (Today page). Ignored if migration 033 hasn't been run yet.
    admin.from('tech_checkins').select('tech_id, date, checked_in_at').gte('date', from).lte('date', to),
  ])
  const shiftData = {
    patterns: check(patterns, 'patterns'),
    overrides: check(overrides, 'overrides'),
    timeOff: check(timeOff, 'time off'),
  }
  const { busyByDate, commissionByDate, turnsByDate } = summarizeDays({
    items: check(items, 'items'), blocks: check(blocks, 'blocks'), slips: check(slips, 'slips'),
    pctFor: id => catalog.techMap.get(id)?.commission_pct,
    durationFor: id => catalog.serviceMap.get(id)?.duration_min ?? 30, excludeApptId, requestPct,
    isAddon: id => { const sv = catalog.serviceMap.get(id); return !!sv && catalog.isAddon(sv) },
  })
  const checkinRows = checkins.error ? [] : (checkins.data ?? [])
  const checkinsByDate = new Map()
  for (const d of new Set(checkinRows.map(r => r.date))) {
    checkinsByDate.set(d, checkinMap(checkinRows.filter(r => r.date === d), salonToUtc(d, 0).getTime()))
  }
  return { shiftData, busyByDate, commissionByDate, turnsByDate, checkinsByDate }
}

// ── Booking window (min notice / max advance) ───────────────────────────────
function bookingWindow(settings) {
  const now = new Date()
  const today = utcToSalon(now).date
  const earliest = utcToSalon(new Date(now.getTime() + settings.minNotice * 60000))
  return { today, earliestDate: earliest.date, earliestMin: earliest.minutes, lastDate: addDays(today, settings.maxAdvance) }
}

function earliestMinFor(date, w) {
  if (date < w.earliestDate || date > w.lastDate) return null
  return date === w.earliestDate ? w.earliestMin : 0
}

function dayFor(catalog, range, date, settings) {
  return buildDay({
    techs: catalog.techs, qualified: catalog.qualified, shiftData: range.shiftData,
    busy: range.busyByDate.get(date) ?? new Map(),
    commission: range.commissionByDate.get(date) ?? new Map(),
    turns: range.turnsByDate.get(date) ?? new Map(),
    checkins: range.checkinsByDate.get(date) ?? new Map(),
    now: date === utcToSalon(new Date()).date ? utcToSalon(new Date()).minutes : null,
    cleanup: settings.cleanup, date, mode: settings.suggestMode, rotation: settings.rotation, flex: settings.flexAny,
  })
}

async function computeSlots(admin, catalog, settings, guests, from, to, w, excludeApptId, maxStay = 0) {
  const range = await loadRange(admin, catalog, from, to, excludeApptId, settings.rotation?.requestPct ?? 50)
  const slots = {}
  for (const d of dateRange(from, to)) {
    const earliest = earliestMinFor(d, w)
    slots[d] = earliest == null ? [] : findStartTimes(dayFor(catalog, range, d, settings), guests, { interval: settings.interval, earliest, maxStay })
  }
  return slots
}

async function findNextAvailable(admin, catalog, settings, guests, after, w, excludeApptId, maxStay = 0) {
  let from = addDays(after, 1)
  while (from <= w.lastDate) {
    const to = [addDays(from, MAX_RANGE_DAYS - 1), w.lastDate].sort()[0]
    const slots = await computeSlots(admin, catalog, settings, guests, from, to, w, excludeApptId, maxStay)
    const hit = Object.keys(slots).sort().find(d => slots[d].length)
    if (hit) return hit
    from = addDays(to, 1)
  }
  return null
}

// ── Input validation ────────────────────────────────────────────────────────
function normalizeGuests(raw, catalog, settings) {
  if (!Array.isArray(raw) || raw.length === 0) throw new PublicError(400, 'Choose at least one service.')
  if (raw.length > settings.maxGroup) throw new PublicError(400, `Groups are limited to ${settings.maxGroup} people.`)
  return raw.map((g, gi) => {
    const lines = Array.isArray(g?.lines) ? g.lines : []
    if (lines.length === 0) throw new PublicError(400, `Choose a service for guest ${gi + 1}.`)
    if (lines.length > MAX_LINES_PER_GUEST) throw new PublicError(400, 'Too many services for one person.')
    return {
      name: typeof g.name === 'string' ? g.name.trim().slice(0, 60) : '',
      lines: lines.map((l, li) => {
        const svc = catalog.serviceMap.get(l?.serviceId)
        if (!svc) throw new PublicError(400, 'One of the services is no longer available. Please start again.', 'STALE')
        const prev = li > 0 ? catalog.serviceMap.get(lines[li - 1]?.serviceId) : null
        const isAddon = catalog.lineIsAddon(svc, prev, l.asAddon)
        if (!isAddon && !catalog.isMain(svc)) throw new PublicError(400, 'One of the services is no longer available. Please start again.', 'STALE')
        let techId = l.techId || null
        // Add-ons ride on their main's tech, so they skip the per-service qualification check.
        if (techId && !catalog.techMap.has(techId)) {
          throw new PublicError(400, 'That team member is no longer available. Please choose again.', 'STALE')
        }
        if (techId && !isAddon && !catalog.qualified.has(`${techId}:${svc.id}`)) {
          throw new PublicError(400, 'That team member is no longer available for this service. Please choose again.', 'STALE')
        }
        return { serviceId: svc.id, techId, duration: svc.duration_min ?? 30, price: Number(svc.price) || 0, name: svc.name, category: svc.category || '', isAddon }
      }),
    }
  })
}

/**
 * Group "take turns" option: total visit length in minutes, caller-chosen.
 * Even when the group asked to "start together" (raw 0/unset), a group search
 * always gets at least AUTO_SPREAD_CAP minutes of internal slack — so if the
 * requested techs can't all start at the exact same instant on a given day,
 * the closest achievable combination still turns up (tagged with its spread by
 * findStartTimes) instead of that day coming back with nothing at all. A
 * caller-chosen "take turns" window larger than the cap is still honoured.
 */
const MAX_STAY_LIMIT = 8 * 60
const AUTO_SPREAD_CAP = 180
function validMaxStay(raw, guests) {
  if (guests.length < 2) return 0
  const n = Math.round(Number(raw))
  const requested = Number.isFinite(n) && n > 0 ? Math.min(MAX_STAY_LIMIT, Math.max(60, n)) : 0
  return Math.max(requested, AUTO_SPREAD_CAP)
}

function validDate(d) { return typeof d === 'string' && DATE_RE.test(d) ? d : null }

function validCustomer(c) {
  const firstName = String(c?.firstName ?? '').trim().slice(0, 60)
  const lastName = String(c?.lastName ?? '').trim().slice(0, 60)
  const email = String(c?.email ?? '').trim().toLowerCase().slice(0, 120)
  const phone = normalizePhone(c?.phone)
  const notes = String(c?.notes ?? '').trim().slice(0, 500)
  if (!firstName || !lastName) throw new PublicError(400, 'Please enter your first and last name.')
  if (!phone) throw new PublicError(400, 'Please enter a valid phone number.')
  if (!EMAIL_RE.test(email)) throw new PublicError(400, 'Please enter a valid email address.')
  return { firstName, lastName, email, phone, notes }
}

// ── Clients ─────────────────────────────────────────────────────────────────
/** Same person? First and last word of the name must match (accents, case, middle names ignored). */
function sameName(a, b) {
  const A = normName(a).split(' ').filter(Boolean)
  const B = normName(b).split(' ').filter(Boolean)
  if (!A.length || !B.length) return false
  return A[0] === B[0] && A[A.length - 1] === B[B.length - 1]
}

/**
 * Which client does an online booking belong to?
 * Same phone (or same email) AND same first + last name → that client.
 * Otherwise a NEW client, even if the phone/email is already on file: families
 * often share a number, and mixing two people would put one person's bookings
 * in the other's "My Appointments". Staff see clients sharing a phone/email
 * under Clients → duplicates and can merge them if it's really one person.
 */
/**
 * The online promo behind a link token, with its discount for these guests' services.
 * null = no token sent. A bad / used / expired token, or one that doesn't apply to the services, is a clear error.
 */
async function promoFor(admin, token, guests) {
  const t = String(token ?? '').trim()
  if (!t) return null
  const gone = new PublicError(400, 'This offer is no longer available.', 'PROMO_GONE')
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(t)) throw gone
  const { data: row } = await admin.from('promo_codes').select('*, promo:online_promos(*)').eq('token_hash', hashToken(t)).maybeSingle()
  if (!row?.promo) throw gone
  let heldBy = null
  if (row.appointment_id) {
    const { data: a } = await admin.from('appointments').select('status').eq('id', row.appointment_id).maybeSingle()
    if (a && !['cancelled', 'no_show'].includes(a.status)) throw new PublicError(409, 'This offer has already been used for a booking.', 'PROMO_USED')
    heldBy = row.appointment_id
  }
  if (!codeUsable({ ...row, appointment_id: heldBy ? null : row.appointment_id })) throw gone
  const p = row.promo
  const promo = { discountType: p.discount_type, discountValue: Number(p.discount_value), categories: p.categories ?? [] }
  const discount = promoDiscount(promo, guests.flatMap(g => g.lines))
  if (!(discount > 0)) throw new PublicError(400, 'This offer doesn\'t apply to the services you picked.', 'PROMO_NOT_APPLICABLE')
  return { codeId: row.id, clientId: row.client_id, name: p.name, discount, allowLoyaltyStack: !!p.allow_loyalty_stack, heldBy, promo }
}

async function findClient(admin, { name, phone, email }) {
  const digits = phoneDigits(phone)
  const emailLike = String(email ?? '').replace(/[\\%_]/g, '\\$&')
  const [byPhone, byEmail] = await Promise.all([
    admin.from('clients').select('id, name, phone, email').ilike('phone', `%${digits.slice(-4)}`),
    email ? admin.from('clients').select('id, name, phone, email').ilike('email', emailLike) : { data: [] },
  ])
  const match =
    check(byPhone, 'clients').find(c => phoneDigits(c.phone) === digits && sameName(c.name, name)) ??
    check(byEmail, 'clients').find(c => sameName(c.name, name))
  return match ?? null
}

/**
 * "Referred by a friend" on /book (migration 073). Records referred_by_id ONLY for a genuinely new client (no paid visit, no completed or
 * imported appointment, no referrer yet) and only for a referrer who is a real returning client (has a paid visit, a different phone and
 * email). The reward itself is paid later, at checkout, on the new client's first PAID visit. Silent on purpose: it never says whether the
 * number matched anyone, so it can't be used to look up who is a client. Never throws.
 */
async function applyReferral(admin, clientId, phone, email) {
  try {
    const digits = phoneDigits(phone)
    if (digits.length < 10) return
    const { data: me } = await admin.from('clients').select('id, phone, email, referred_by_id').eq('id', clientId).maybeSingle()
    if (!me || me.referred_by_id || phoneDigits(me.phone) === digits) return
    if (await hasVisits(admin, clientId)) return
    const { count } = await admin.from('appointments').select('id', { count: 'exact', head: true }).eq('client_id', clientId).eq('status', 'completed')
    if (count) return
    const { data: cands } = await admin.from('clients').select('id, phone, email').ilike('phone', `%${digits.slice(-4)}`)
    const ref = check({ data: cands }, 'clients').find(c => c.id !== clientId && phoneDigits(c.phone) === digits)
    if (!ref) return
    const mine = [normEmail(me.email ?? ''), normEmail(email ?? '')].filter(Boolean)
    if (ref.email && mine.includes(normEmail(ref.email))) return
    if (!(await hasVisits(admin, ref.id))) return
    await admin.from('clients').update({ referred_by_id: ref.id }).eq('id', clientId)
  } catch (e) { console.error('referral', e?.message) }
}

async function findOrCreateClient(admin, { name, phone, email }) {
  const match = await findClient(admin, { name, phone, email })
  if (match) {
    // Fill a blank email only for a client with no visits yet: on a client with history, an email typed by
    // whoever knows their name + phone must not become "theirs" (it would unlock an online account).
    if (!match.email && email && !(await hasVisits(admin, match.id))) await admin.from('clients').update({ email }).eq('id', match.id)
    return match.id
  }
  // New client records are stored tidy even if the browser sent odd capitals
  return insertClient(admin, { name: nameCase(name), phone, email: email ? emailCase(email) : email })
}

async function insertClient(admin, { name, phone, email }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: top } = await admin.from('clients').select('client_id_number')
      .lt('client_id_number', 100000000).order('client_id_number', { ascending: false }).limit(1).maybeSingle()
    const { data, error } = await admin.from('clients').insert({
      name, phone, email, visit_count: 0, visit_dates: [],
      client_id_number: (top?.client_id_number ?? 0) + 1 + attempt,
    }).select('id').single()
    if (!error) return data.id
    if (error.code !== '23505') throw new Error(`client insert: ${error.message}`)
  }
  return null
}

// ── Client accounts (migration 031) ─────────────────────────────────────────
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Record a marketing consent change (CASL: when + where). No-op if unchanged. */
async function setMarketing(admin, clientId, optIn, source) {
  if (!clientId) return
  const { data: c } = await admin.from('clients').select('marketing_opt_in').eq('id', clientId).maybeSingle()
  if (!c || !!c.marketing_opt_in === optIn) return
  const { error } = await admin.from('clients').update({
    marketing_opt_in: optIn, marketing_consent_at: new Date().toISOString(), marketing_consent_source: source,
  }).eq('id', clientId)
  if (error) throw new Error(`marketing consent: ${error.message}`)
}

/** Client for an unsubscribe token from an email link (migration 041), or null. */
async function clientForUnsubscribe(admin, token) {
  if (!UUID_RE.test(String(token ?? ''))) return null
  const { data } = await admin.from('client_marketing_tokens').select('client:clients(id, name, marketing_opt_in)').eq('token', token).maybeSingle()
  return data?.client ?? null
}

/** A still-valid account invite (Clients → Email clients → invite), or null. */
async function loadInvite(admin, token) {
  if (!validSessionToken(token)) return null
  const { data: inv } = await admin.from('client_invites').select('*, client:clients(id, name, email)')
    .eq('token_hash', hashToken(token)).maybeSingle()
  if (!inv?.client || inv.used_at || Date.parse(inv.expires_at) < Date.now()) return null
  return inv
}

/** A still-valid password-reset link (migration 047), or null. */
async function loadResetRow(admin, token) {
  if (!validSessionToken(token)) return null
  const { data: row } = await admin.from('client_email_tokens')
    .select('*, account:client_accounts(id, email, email_verified_at, client:clients(name))')
    .eq('purpose', 'reset').eq('secret_hash', hashToken(token)).maybeSingle()
  if (!row?.account || row.used_at || Date.parse(row.expires_at) < Date.now()) return null
  return row
}

async function hasAccount(admin, clientId) {
  if (!clientId) return false
  const { data } = await admin.from('client_accounts').select('id').eq('client_id', clientId).maybeSingle()
  return !!data
}

/** Online-account emails need BOTH the owner's switch (Settings → Emails) and a working Resend setup. */
function googleOn(settings) {
  return !!settings.googleSignin && googleConfigured()
}

function accountEmailsOn(settings) {
  return !!settings.accountEmails && emailConfigured()
}

/** Reason a new password is refused: too easy to guess, or found in a public breach list. */
async function passwordProblem(password, ctx) {
  return weakPasswordReason(password, ctx)
    || ((await isBreachedPassword(password)) ? 'That password has appeared in a data breach, so it is not safe to use. Please choose another.' : null)
}

/** Heads-up email after a sensitive change. Awaited, never throws. */
async function sendSecurityAlert(admin, { to, kind, newEmail }) {
  try {
    const settings = await loadSettings(admin)
    if (!accountEmailsOn(settings)) return
    await sendClientEmail({ to, salonName: settings.salonName, ...alertEmail({ salonName: settings.salonName, kind, newEmail }) })
  } catch (err) { console.error('[account] security alert', err) }
}

// ── One-time codes / links for client accounts (migration 047) ──
/** Makes a new code (verify / change) or link token (reset); older unused ones for the same purpose stop working. */
async function issueEmailToken(admin, { accountId, purpose, email }) {
  const id = randomUUID()
  const reset = purpose === 'reset'
  const secret = reset ? newLinkToken() : newCode()
  await admin.from('client_email_tokens').update({ used_at: new Date().toISOString() })
    .eq('account_id', accountId).eq('purpose', purpose).is('used_at', null)
  const { error } = await admin.from('client_email_tokens').insert({
    id, account_id: accountId, purpose, email,
    secret_hash: reset ? hashToken(secret) : codeHash(id, secret),
    expires_at: new Date(Date.now() + (reset ? RESET_MINUTES : CODE_MINUTES) * 60000).toISOString(),
  })
  if (error) throw new Error(`email token insert: ${error.message}`)
  return secret
}

/** Emails a verify / change code. Awaited by callers: Vercel freezes the function once the response is sent. */
async function sendAccountCode(admin, { accountId, purpose, email, baseUrl = null }) {
  const settings = await loadSettings(admin)
  const code = await issueEmailToken(admin, { accountId, purpose, email })
  // A verify code can also carry a one-tap link (24 h, single use)
  const url = baseUrl && purpose === 'verify' ? `${baseUrl}/book/verify?t=${encodeURIComponent(await issueVerifyLink(admin, accountId, email))}` : null
  await sendClientEmail({ to: email, salonName: settings.salonName, ...codeEmail({ salonName: settings.salonName, code, purpose, url }) })
}

/** A one-tap verify-email link token for this account + address (older unused ones stop working). Migration 069. */
export async function issueVerifyLink(admin, accountId, email) {
  const token = newLinkToken()
  await admin.from('client_email_tokens').update({ used_at: new Date().toISOString() })
    .eq('account_id', accountId).eq('purpose', 'verifylink').is('used_at', null)
  const { error } = await admin.from('client_email_tokens').insert({
    account_id: accountId, purpose: 'verifylink', email, secret_hash: hashToken(token),
    expires_at: new Date(Date.now() + VERIFY_LINK_HOURS * 3600000).toISOString(),
  })
  if (error) throw new Error(`verify link insert: ${error.message}`)
  return token
}

/** Checks a typed code against the newest unused one; throws a friendly error, counts wrong tries. */
async function consumeCode(admin, accountId, purpose, input) {
  const { data: row } = await admin.from('client_email_tokens').select('*')
    .eq('account_id', accountId).eq('purpose', purpose).is('used_at', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!row || Date.parse(row.expires_at) < Date.now()) throw new PublicError(400, 'That code has expired. Please ask for a new one.', 'CODE_EXPIRED')
  if (row.attempts >= MAX_CODE_ATTEMPTS) throw new PublicError(429, 'Too many wrong codes. Please ask for a new one.', 'CODE_EXPIRED')
  const code = cleanCode(input)
  if (code.length !== 6 || codeHash(row.id, code) !== row.secret_hash) {
    await admin.from('client_email_tokens').update({ attempts: row.attempts + 1 }).eq('id', row.id)
    throw new PublicError(400, 'That code is not right.', 'CODE_WRONG')
  }
  const { data: claimed } = await admin.from('client_email_tokens').update({ used_at: new Date().toISOString() })
    .eq('id', row.id).is('used_at', null).select('id')
  if (!claimed?.length) throw new PublicError(400, 'That code has already been used.', 'CODE_EXPIRED')
  return row
}

async function startSession(admin, accountId, remember) {
  const token = newSessionToken()
  const ms = remember ? SESSION_DAYS_REMEMBER * 86400000 : SESSION_HOURS_SHORT * 3600000
  const { error } = await admin.from('client_sessions').insert({
    token_hash: hashToken(token), account_id: accountId, expires_at: new Date(Date.now() + ms).toISOString(),
  })
  if (error) throw new Error(`session insert: ${error.message}`)
  if (Math.random() < 0.05) await admin.from('client_sessions').delete().lt('expires_at', new Date().toISOString())
  return { session: token, remember: !!remember }
}

/** The signed-in account + client, or a 401 the page turns into "please log in". */
async function loadSession(admin, token) {
  const signedOut = new PublicError(401, 'Please log in again.', 'SIGNED_OUT')
  if (!validSessionToken(token)) throw signedOut
  const { data: s } = await admin.from('client_sessions').select('account_id, expires_at')
    .eq('token_hash', hashToken(token)).maybeSingle()
  if (!s || Date.parse(s.expires_at) < Date.now()) throw signedOut
  const { data: acct } = await admin.from('client_accounts')
    .select('*, client:clients(*)').eq('id', s.account_id).maybeSingle()
  if (!acct?.client) throw signedOut
  return acct
}

function profileOf(acct) {
  const name = String(acct.client.name ?? '').trim()
  const i = name.indexOf(' ')
  return {
    name,
    firstName: i > 0 ? name.slice(0, i) : name,
    lastName: i > 0 ? name.slice(i + 1) : '',
    phone: acct.client.phone ?? '',
    email: acct.email,
    emailVerified: !!acct.email_verified_at,
    hasPassword: !!acct.password_hash, // false = signs in with Google only
    google: !!acct.google_sub,
    preferredTechIds: acct.client.preferred_tech_ids ?? [],
    marketingOptIn: !!acct.client.marketing_opt_in,
    birthday: acct.client.birthday ?? '', // 'MM-DD' (066), set by the client
    clientNotes: acct.client.client_notes ?? '', // "Notes for staff" the client wrote themselves (053)
    marketingConsentAt: acct.client.marketing_consent_at ?? null,
  }
}

// ── Appointment helpers ─────────────────────────────────────────────────────
const round2 = n => Math.round(n * 100) / 100

/** taxRate: settings.taxRate at the time this is built — tax isn't stored
 * per booking, so this always reflects the salon's current rate. */
export function summarize(appt, techMap, allTechs, taxRate = 0) {
  const items = [...(appt.items ?? [])].sort((a, b) => a.guest_index - b.guest_index || a.start_at.localeCompare(b.start_at))
  const techName = id => techMap.get(id)?.name ?? allTechs.get(id)?.name ?? 'Team member'
  const guests = []
  for (const it of items) {
    let g = guests.find(x => x.index === it.guest_index)
    if (!g) {
      g = { index: it.guest_index, name: it.guest_index === 0 ? (it.guest_name || appt.customer_name) : (it.guest_name || `Guest ${it.guest_index + 1}`), services: [] }
      guests.push(g)
    }
    const s = utcToSalon(it.start_at)
    const e = utcToSalon(it.end_at)
    // A flexible ("any professional") booking has no fixed tech: clients are told "Any professional"; staff emails say who it is with for now
    g.services.push({ name: it.service_name, tech: it.flexible ? 'Any professional' : techName(it.tech_id), start: s.minutes, end: e.minutes, price: Number(it.price) || 0, ...(it.flexible ? { flexible: true, provisional: techName(it.tech_id) } : {}) })
  }
  const first = items[0] ? utcToSalon(items[0].start_at) : null
  const lastEnd = items.reduce((m, it) => (it.end_at > m ? it.end_at : m), items[0]?.end_at ?? '')
  // Tips aren't collected online, so there's nothing to tax but the services.
  // Custom-price ("TBD") services aren't in this subtotal; their tax is added
  // at checkout along with their price — same as the tax-TBD display rule below.
  const subtotal = items.reduce((s, it) => s + (Number(it.price) || 0), 0)
  const promoDiscount = Math.min(round2(Number(appt.promo_discount) || 0), subtotal)
  const taxAmount = round2((subtotal - promoDiscount) * taxRate)
  return {
    code: appt.booking_code ?? null,
    promoName: promoDiscount > 0 ? (appt.promo_name || 'Promo') : null,
    promoDiscount,
    // Open change request (migration 030); handled ones aren't shown to the client
    changeRequest: appt.change_request && !appt.change_request_handled_at
      ? { message: appt.change_request, at: appt.change_requested_at }
      : null,
    date: first?.date ?? null,
    start: first?.minutes ?? null,
    end: lastEnd ? utcToSalon(lastEnd).minutes : null,
    status: appt.status,
    subtotal,
    taxRate,
    taxAmount,
    total: round2(subtotal - promoDiscount + taxAmount),
    guests,
  }
}

// Plain-text body for a staff notification email, from a summarize() result.
function emailBodyFor(summary, appt) {
  const time = summary.start != null
    ? `${formatTime(fromMinutes(summary.start))}${summary.end != null ? ` – ${formatTime(fromMinutes(summary.end))}` : ''}`
    : 'N/A'
  return [
    `Client: ${appt.customer_name || 'N/A'}`,
    `Phone: ${appt.customer_phone || 'N/A'}`,
    `Email: ${appt.customer_email || 'N/A'}`,
    '',
    `Date: ${summary.date ?? 'N/A'}`,
    `Time: ${time}`,
    '',
    'Services:',
    ...summary.guests.flatMap(g => g.services.map(s => `  - ${s.name} with ${s.flexible ? 'Any professional (no tech assigned; can go to any free tech)' : s.tech} ($${s.price.toFixed(2)})`)),
    '',
    `Total: $${summary.total.toFixed(2)}`,
    `Booking ID: ${summary.code ?? appt.booking_code ?? 'N/A'}`,
  ].join('\n')
}

function firstStartMs(appt) {
  return Math.min(...(appt.items ?? []).map(it => Date.parse(it.start_at)))
}

/** May the client cancel this booking online right now? Inside the notice window only when the owner allows cancelling any time. */
function canCancel(appt, settings) {
  if (canChange(appt, settings)) return true
  return !!settings.cancelAnytime && ['pending', 'booked'].includes(appt.status) && firstStartMs(appt) > Date.now()
}

function canChange(appt, settings) {
  return ['pending', 'booked'].includes(appt.status) && firstStartMs(appt) - Date.now() >= settings.cutoffHours * 3600000
}

async function loadByToken(admin, token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw new PublicError(404, 'Booking not found.')
  const { data, error } = await admin.from('appointments').select('*, items:appointment_items(*)').eq('manage_token', token).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new PublicError(404, 'Booking not found.')
  return data
}

/**
 * Cancel / reschedule need the booking ID as well as the manage token.
 * Phone + last name lookups (easy for others to know) only get the token, so
 * they can view and send a change request, but not change the booking.
 * Clients signed in to "My Appointments" and booking-ID lookups have the ID.
 */
async function loadForChange(admin, body) {
  const appt = await loadByToken(admin, body.token)
  const code = String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!code || code !== appt.booking_code) {
    throw new PublicError(403, 'To cancel or reschedule online, look up your booking with its booking ID, or log in. You can also send a change request.', 'NEED_CODE')
  }
  return appt
}

async function allTechNames(admin) {
  const rows = check(await admin.from('nail_techs').select('id, name'), 'techs')
  return new Map(rows.map(t => [t.id, t]))
}

/** Guests/lines for re-planning an existing appointment (reschedule). */
function guestsFromAppointment(appt, catalog) {
  const byGuest = new Map()
  const items = [...appt.items].sort((a, b) => a.guest_index - b.guest_index || a.start_at.localeCompare(b.start_at))
  for (const it of items) {
    if (!byGuest.has(it.guest_index)) {
      byGuest.set(it.guest_index, { name: it.guest_name ?? '', offset: Math.round((Date.parse(it.start_at) - firstStartMs(appt)) / 60000), lines: [] })
    }
    const known = it.service_id && catalog.serviceMap.has(it.service_id)
    const g = byGuest.get(it.guest_index)
    const prevSvc = g.lines.length ? catalog.serviceMap.get(g.lines[g.lines.length - 1].serviceId) : null
    g.lines.push({
      isAddon: known ? catalog.lineIsAddon(catalog.serviceMap.get(it.service_id), prevSvc) : false,
      serviceId: it.service_id,
      // Keep a specifically requested tech; otherwise let anyone qualified take it
      techId: it.tech_requested || !known ? it.tech_id : null,
      duration: Math.round((Date.parse(it.end_at) - Date.parse(it.start_at)) / 60000),
      price: Number(it.price) || 0,
      name: it.service_name,
    })
  }
  return [...byGuest.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g)
}

function itemRows(appointmentId, guests, assignment, date, flexAny = false) {
  return assignment.map((a, i) => {
    const g = guests[a.gi]
    const l = g.lines[a.li]
    return {
      appointment_id: appointmentId,
      guest_index: a.gi,
      // Guest 0 is the person booking; it only carries a name when they booked for someone else and left themselves out
      guest_name: g.name || null,
      service_id: l.serviceId,
      service_name: l.name,
      tech_id: a.techId,
      tech_requested: a.requested,
      start_at: salonToUtc(date, a.start).toISOString(),
      end_at: salonToUtc(date, a.end).toISOString(),
      price: l.price,
      sort_order: i,
      active: true,
      enforce_no_overlap: true,
      // "Any professional": the tech is only provisional, the engine may move the booking (needs migration 058)
      ...(flexAny && !a.requested ? { flexible: true } : {}),
    }
  })
}

/** Insert items; if migration 058 hasn't been run, retry without the `flexible` marker so booking still works. */
async function insertItems(admin, rows) {
  let ins = await admin.from('appointment_items').insert(rows)
  if (ins.error && /flexible/.test(ins.error.message ?? '')) ins = await admin.from('appointment_items').insert(rows.map(({ flexible: _f, ...r }) => r))
  return ins
}

/** Move flexible bookings to the techs flexMove.mjs chose (a client wanting a specific tech took their slot). */
async function applyMoves(admin, moves, techMap = new Map()) {
  for (const m of moves ?? []) {
    const { error } = await admin.from('appointment_items').update({ tech_id: m.to }).in('id', m.itemIds)
    if (error) throw new Error(`move flexible booking: ${error.message}`)
    // Silent for the client; staff can see it in the activity log (best effort, never blocks the booking)
    if (m.apptId) {
      await admin.from('activity_log').insert({
        actor_kind: 'system', actor_name: 'Any-professional engine', entity: 'appointment', entity_id: m.apptId, action: 'tech_moved',
        from_value: techMap.get(m.from)?.name ?? null, to_value: techMap.get(m.to)?.name ?? null,
        detail: 'Flexible "any professional" booking moved to make room', flagged: false,
      }).then(() => {}, () => {})
    }
  }
}

async function planAt(admin, catalog, settings, guests, date, start, excludeApptId, maxStay = 0) {
  const w = bookingWindow(settings)
  const earliest = earliestMinFor(date, w)
  if (earliest == null || !Number.isInteger(start) || start < earliest || start < 0 || start >= 1440) {
    throw new PublicError(409, 'That time is no longer available. Please pick another time.', 'TAKEN')
  }
  const range = await loadRange(admin, catalog, date, date, excludeApptId, settings.rotation?.requestPct ?? 50)
  const day = dayFor(catalog, range, date, settings)
  const assignment = assignAt(day, guests, start, { maxStay, step: settings.interval })
  if (!assignment) throw new PublicError(409, 'Sorry, that time was just taken. Please pick another time.', 'TAKEN')
  // Flexible mode: which "any" bookings must step aside for this one (null = they can't, so the time is taken)
  if (settings.flexAny) {
    const moves = planMoves(day, assignment.map(a => ({ techId: a.techId, start: a.start, end: a.end, gi: a.gi })))
    if (moves == null) throw new PublicError(409, 'Sorry, that time was just taken. Please pick another time.', 'TAKEN')
    assignment.moves = moves // read by book / reschedule, which apply them
  }
  return assignment
}

/** A tech's photo URL for the booking pages (https only), or null. */
const techPhoto = t => (/^https:\/\/[^\s"'<>]+$/i.test(t.photo_url ?? '') ? t.photo_url : null)

/** Branding fields the public booking pages may see (not the staff-app switch). */
function publicBrand(b) {
  return {
    color: b.color, font: b.font, headline: b.headline, welcome: b.welcome, footer: b.footer, logoUrl: b.logoUrl,
    // Booking page style (Admin → Branding)
    style: b.style, headingFont: b.headingFont, button: b.button, shape: b.shape, bg: b.bg,
    glow: b.glow, accent: b.accent, topbar: b.topbar, logoBig: b.logoBig,
  }
}

// ── Waitlist (api/_lib/waitlist.mjs gets what it needs from here, so there is no circular import) ──
const wl = makeWaitlist({
  PublicError, loadSettings, loadCatalog, normalizeGuests, computeSlots, bookingWindow, planAt, itemRows, insertItems, applyMoves,
  findOrCreateClient, findClient, validCustomer, summarize, notifyStaff, emailBodyFor, salonFor, loadForChange, canChange, allTechNames, guestsFromAppointment,
  overLimit, recordHit, clientIp, isStaff, publicBrand,
})
/** The online menu exactly as /book sees it (services with add-ons, techs with their services), for emails that link to a rebook. */
export function onlineMenu(admin, req) { return actions.config(admin, {}, req) }
/** Email "Take this time" for the given dates (after a cancellation or move). Never throws. */
export const kickWaitlist = wl.kick
/** Staff waitlist actions for /api/notify (staff + role already verified there). */
export const staffWaitlistAction = wl.staffAction

// The salon day a booking starts on (for "a time opened up" after it is cancelled or moved)
function apptDate(appt) {
  const ms = Math.min(...(appt.items ?? []).map(i => Date.parse(i.start_at)))
  return Number.isFinite(ms) ? utcToSalon(new Date(ms)).date : null
}

// ── Actions ─────────────────────────────────────────────────────────────────
const actions = {
  ...wl.actions,
  async config(admin, _body, req) {
    const settings = await loadSettings(admin)
    // Offers nobody answered in time: offer those times to the next people (no timer needed, the booking page is visited often)
    if (settings.waitlistOn) await wl.recheck(admin, settings, req)
    // `brand` is sent even when booking is off, so the "unavailable" page is styled too.
    const brand = publicBrand(settings.brand)
    const tracking = { gtmId: settings.gtmId, currency: settings.currency }
    const googleEnabled = googleOn(settings)
    // "Directions" on a client's next visit (same link as the confirmation email); also when booking
    // is off, since clients can still have bookings the salon made for them.
    const place = { directionsUrl: salonLinks({ address: settings.address, mapsUrl: settings.mapsUrl }).directionsUrl || null, address: settings.address || null, phone: settings.phone || null }
    if (!settings.enabled) return { enabled: false, salonName: settings.salonName, brand, tracking, googleEnabled, ...place }
    const catalog = await loadCatalog(admin)
    const w = bookingWindow(settings)
    return {
      enabled: true,
      googleEnabled,
      salonName: settings.salonName,
      ...place,
      brand,
      tracking,
      maxGroup: settings.maxGroup,
      cutoffHours: settings.cutoffHours,
      taxRate: settings.taxRate,
      // "+N credits with this visit" on the confirmation (only while the loyalty program is on)
      referral: settings.referralBonus > 0, // "Referred by a friend?" box on the details step (new clients; the bonus is paid at checkout)
      loyalty: settings.loyaltyOn && settings.loyaltySpend > 0 ? { spend: settings.loyaltySpend, value: settings.loyaltyValue, goal: settings.loyaltyGoal } : null,
      today: w.today,
      lastDate: w.lastDate,
      waitlist: settings.waitlistOn && emailConfigured(),
      waitlistMinutes: settings.waitlistOfferMin,
      services: sortServices(catalog.services, settings.categoryOrder).map(s => ({
        id: s.id, name: s.name, category: s.category, price: Number(s.price) || 0, duration: s.duration_min ?? 30,
        description: typeof s.description === 'string' ? s.description.slice(0, 300) : '',
        imageUrl: typeof s.image_url === 'string' && s.image_url ? s.image_url : null,
        isAddon: catalog.isAddon(s),
        // A main in the menu: every non-add-on, plus add-ons whose category is also_main.
        isMain: catalog.isMain(s),
        exclusiveGroup: catalog.isMain(s) ? (s.exclusive_group || null) : null,
        addonIds: catalog.addonIdsFor(s),
      })),
      techs: catalog.techs.map(t => ({
        id: t.id, name: t.name, bio: t.bio ?? '', color: techColor(t), photoUrl: techPhoto(t),
        serviceIds: catalog.services.filter(s => catalog.qualified.has(`${t.id}:${s.id}`)).map(s => s.id),
      })),
    }
  },

  /** Privacy Policy or Terms of Service (shown even when online booking is off). */
  async legal(admin, body) {
    const settings = await loadSettings(admin)
    const doc = legalDocument(body.doc, settings.legal)
    if (!doc) throw new PublicError(404, 'Page not found.')
    return {
      salonName: settings.salonName, brand: publicBrand(settings.brand),
      tracking: { gtmId: settings.gtmId, currency: settings.currency }, doc,
    }
  },

  async availability(admin, body) {
    const settings = await loadSettings(admin)
    if (!settings.enabled) throw new PublicError(403, 'Online booking is not available right now.', 'CLOSED')
    const catalog = await loadCatalog(admin)
    const guests = normalizeGuests(body.guests, catalog, settings)
    return slotsResponse(admin, catalog, settings, guests, body, null, validMaxStay(body.maxStay, guests))
  },

  /** Exact schedule for a chosen time, so the client can confirm it before booking. */
  async plan(admin, body) {
    const settings = await loadSettings(admin)
    if (!settings.enabled) throw new PublicError(403, 'Online booking is not available right now.', 'CLOSED')
    const catalog = await loadCatalog(admin)
    const guests = normalizeGuests(body.guests, catalog, settings)
    const date = validDate(body.date)
    if (!date) throw new PublicError(400, 'Please pick a date.')
    const assignment = await planAt(admin, catalog, settings, guests, date, body.start, null, validMaxStay(body.maxStay, guests))
    const rows = itemRows(null, guests, assignment, date, settings.flexAny)
    // A preview never fails because of the offer (expired, used, wrong person): it just shows the normal price; booking itself is strict
    const promo = await promoFor(admin, body.promoToken, guests).catch(() => null)
    return { plan: summarize({ customer_name: 'Yourself', status: 'booked', items: rows, promo_name: promo?.name, promo_discount: promo?.discount }, catalog.techMap, new Map(), settings.taxRate) }
  },

  async book(admin, body, req) {
    if (body.website) throw new PublicError(400, 'Something went wrong. Please call the salon.')
    const settings = await loadSettings(admin)
    if (!settings.enabled) throw new PublicError(403, 'Online booking is not available right now.', 'CLOSED')
    const ipKey = `book:${clientIp(req)}`
    if (!(await isStaff(admin, req)) && await overLimit(admin, ipKey, BOOK_LIMIT)) {
      throw new PublicError(429, 'Too many bookings from this device. Please call the salon to book.')
    }
    const catalog = await loadCatalog(admin)
    const guests = normalizeGuests(body.guests, catalog, settings)
    const customer = validCustomer(body.customer)
    const date = validDate(body.date)
    if (!date) throw new PublicError(400, 'Please pick a date.')

    const assignment = await planAt(admin, catalog, settings, guests, date, body.start, null, validMaxStay(body.maxStay, guests))
    const total = guests.reduce((s, g) => s + g.lines.reduce((x, l) => x + l.price, 0), 0)
    const status = settings.threshold > 0 && total > settings.threshold ? 'pending' : 'booked'
    const typedName = `${customer.firstName} ${customer.lastName}`
    let name = typedName
    // Signed in and not booking for someone else: the visit belongs to THEIR client record, whatever name / phone / email is on the form
    // (the typed phone and email stay on the appointment as the contact for this booking). A bad or expired session just falls back to matching.
    // Booking for someone else while signed in: the visit, credits and visit count still go to the BOOKER; the appointment carries the
    // guest's own name / phone / email (the calendar shows "Guest of <booker>"). Staff split it off to the guest's own profile if they ask.
    let ownClient = null
    if (body.session) {
      try { ownClient = (await loadSession(admin, body.session)).client } catch { ownClient = null }
      if (ownClient?.name && body.forSomeoneElse !== true) name = String(ownClient.name).trim()
    }
    // Online promo: personal and single-use. It must be the client the offer was emailed to (checked BEFORE a new client could be created).
    const promo = await promoFor(admin, body.promoToken, guests)
    if (promo) {
      const who = ownClient ?? await findClient(admin, { name, phone: customer.phone, email: customer.email })
      if (!who || who.id !== promo.clientId) throw new PublicError(403, 'This offer was sent to a different client. Please book with the same name and email it was sent to, or book without the offer.', 'PROMO_CLIENT')
    }
    const clientId = ownClient ? ownClient.id : await findOrCreateClient(admin, { name, phone: customer.phone, email: customer.email })
    // Ticked "Send me news and offers" (never unticks an earlier yes)
    if (body.marketingOptIn === true) await setMarketing(admin, clientId, true, 'online')
    // Referred by a friend (new clients only; see applyReferral)
    if (body.referrerPhone && settings.referralBonus > 0) await applyReferral(admin, clientId, String(body.referrerPhone), customer.email)

    const { data: appt, error } = await admin.from('appointments').insert({
      client_id: clientId,
      customer_name: name,
      customer_phone: customer.phone,
      customer_email: customer.email,
      status,
      source: 'online',
      total_price: total,
      customer_notes: customer.notes || null,
      seen_by_staff: false,
      ...(promo ? { promo_code_id: promo.codeId, promo_name: promo.name, promo_discount: promo.discount, promo_loyalty_stack: promo.allowLoyaltyStack } : {}),
    }).select('*').single()
    if (error) throw new Error(`appointment insert: ${error.message}`)
    if (promo) {
      // Reserve the code for this booking (first booking wins; a cancelled booking frees it again)
      const held = await admin.from('promo_codes').update({ appointment_id: appt.id }).eq('id', promo.codeId).is('redeemed_at', null)
        .or(promo.heldBy ? `appointment_id.is.null,appointment_id.eq.${promo.heldBy}` : 'appointment_id.is.null').select('id')
      if (held.error || !held.data?.length) {
        await admin.from('appointments').delete().eq('id', appt.id)
        throw new PublicError(409, 'This offer was just used. Please book without it.', 'PROMO_USED')
      }
    }

    const rows = itemRows(appt.id, guests, assignment, date, settings.flexAny)
    await applyMoves(admin, assignment.moves, catalog.techMap)
    const ins = await insertItems(admin, rows)
    if (ins.error) {
      await admin.from('appointments').delete().eq('id', appt.id) // the FK frees a reserved promo code
      if (ins.error.code === '23P01') throw new PublicError(409, 'Sorry, that time was just taken. Please pick another time.', 'TAKEN')
      throw new Error(`items insert: ${ins.error.message}`)
    }
    await recordHit(admin, ipKey)
    const summary = summarize({ ...appt, items: rows }, catalog.techMap, new Map(), settings.taxRate)
    await notifyStaff(settings, 'staff_book', {
      subject: `New booking — ${name}, ${summary.date ?? date}`,
      text: emailBodyFor(summary, appt),
      replyTo: customer.email || undefined,
    })
    const accountExists = await hasAccount(admin, clientId)
    const canClaim = !accountExists && await bookingEmailMatchesClient(admin, { ...appt, client_id: clientId })
    await notifyClient(settings, 'client_confirm', customer.email, buildClientEmail({
      kind: status === 'pending' ? 'pending' : 'confirmed',
      summary, appt, salon: salonFor(settings), baseUrl: siteBaseUrl(req),
      claim: canClaim ? claimFor(settings, summary) : null,
    }))
    return {
      summary,
      // For "create an account" on the confirmation screen
      token: appt.manage_token,
      hasAccount: accountExists,
      // false = an existing client with a different email on file: no account offer (ask the salon for an invite)
      canClaim,
      email: customer.email,
      // Whether a confirmation email went out (the client confirmation switch + "confirmed" type on, Resend set up)
      emailed: !settings.clientEmailsBlocked && !!customer.email && settings.emailPrefs?.client_confirm === true && emailConfigured(),
      // Always the same answer when a referral was typed (never reveals whether it was accepted)
      referralNoted: !!(body.referrerPhone && settings.referralBonus > 0),
    }
  },

  /** What a promo link offers (shown on /book before anything is picked). Never says whose it is. */
  async 'promo-info'(admin, body) {
    const t = String(body.token ?? '').trim()
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(t)) return { valid: false }
    const { data: row } = await admin.from('promo_codes').select('*, promo:online_promos(*)').eq('token_hash', hashToken(t)).maybeSingle()
    if (!row?.promo) return { valid: false }
    let heldBy = null
    if (row.appointment_id) {
      const { data: a } = await admin.from('appointments').select('status').eq('id', row.appointment_id).maybeSingle()
      if (a && !['cancelled', 'no_show'].includes(a.status)) return { valid: false, reason: 'used' }
      heldBy = row.appointment_id
    }
    if (!codeUsable({ ...row, appointment_id: heldBy ? null : row.appointment_id })) return { valid: false, reason: row.redeemed_at ? 'used' : 'expired' }
    const p = row.promo
    return { valid: true, promo: { name: p.name, discountType: p.discount_type, discountValue: Number(p.discount_value), categories: p.categories ?? [], allowLoyaltyStack: !!p.allow_loyalty_stack, expires: row.expires_at } }
  },

  async lookup(admin, body, req) {
    const settings = await loadSettings(admin)
    const ipKey = `lookup:${clientIp(req)}`
    if (!(await isStaff(admin, req)) && await overLimit(admin, ipKey, LOOKUP_LIMIT)) {
      throw new PublicError(429, 'Too many attempts. Please wait 15 minutes, or call the salon.')
    }
    let mine
    if (body.code != null) {
      // Booking ID: one appointment. Spaces, dashes and lower case are fine.
      const code = String(body.code).toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!CODE_RE.test(code)) {
        await recordHit(admin, ipKey)
        throw new PublicError(400, 'A booking ID has 8 letters and numbers, e.g. K7QM4XPA.')
      }
      const row = check(await admin.from('appointments').select('*, items:appointment_items(*)')
        .eq('booking_code', code).maybeSingle(), 'lookup')
      if (!row || (row.items ?? []).length === 0) {
        await recordHit(admin, ipKey)
        throw new PublicError(404, "We couldn't find a booking with that ID. Check the code, or search by phone number instead.")
      }
      // From the "Manage booking" pop-up: the phone or email booked with must match too. Same answer as
      // "not found", so nobody can tell a real ID from a wrong contact.
      const contact = String(body.contact ?? '').trim().slice(0, 120)
      if (contact) {
        const digits = phoneDigits(contact)
        const same = contact.includes('@')
          ? normEmail(contact) === normEmail(row.customer_email ?? '')
          : digits.length >= 6 && digits === phoneDigits(row.customer_phone)
        if (!same) {
          await recordHit(admin, ipKey)
          throw new PublicError(404, "We couldn't find a booking with that ID and phone or email. Check them and try again.")
        }
      }
      if (row.status === 'cancelled') throw new PublicError(404, 'This booking was cancelled.')
      mine = [row]
    } else {
      const digits = phoneDigits(body.phone)
      const last = normName(body.lastName)
      if (digits.length < 6 || !last) throw new PublicError(400, 'Enter your phone number and last name.')

      const rows = check(await admin.from('appointments').select('*, items:appointment_items(*)')
        .ilike('customer_phone', `%${digits.slice(-4)}`).order('created_at', { ascending: false }).limit(300), 'lookup')
      mine = rows.filter(a =>
        phoneDigits(a.customer_phone) === digits &&
        ` ${normName(a.customer_name)} `.includes(` ${last} `) &&
        (a.items ?? []).length > 0)

      if (mine.length === 0) {
        await recordHit(admin, ipKey)
        throw new PublicError(404, "We couldn't find any bookings for that phone number and last name.")
      }
    }

    const techs = await allTechNames(admin)
    const now = Date.now()
    const upcoming = mine
      .filter(a => ACTIVE_STATUSES.includes(a.status) && Math.max(...a.items.map(it => Date.parse(it.end_at))) > now)
      .sort((a, b) => firstStartMs(a) - firstStartMs(b))
      .map(a => {
        const s = { token: a.manage_token, canChange: canChange(a, settings), canCancel: canCancel(a, settings), ...summarize(a, new Map(), techs, settings.taxRate) }
        // Phone + last name are easy to know; the booking ID is what proves it's
        // the client (it unlocks account creation), so don't reveal it here.
        if (body.code == null) s.code = null
        return s
      })
    // Visit history is only for signed-in clients ("My Appointments")
    const clientId = mine.find(a => a.client_id)?.client_id ?? null
    return {
      upcoming, past: [], cutoffHours: settings.cutoffHours,
      // Offer "create an account" using one of their own bookings as proof
      // Only after a booking-ID lookup: phone + last name are too easy to know
      canCreateAccount: body.code != null && !!clientId && upcoming.length > 0 && !(await hasAccount(admin, clientId))
        && await bookingEmailMatchesClient(admin, mine.find(a => a.manage_token === upcoming[0]?.token) ?? mine.find(a => a.client_id)),
      accountToken: upcoming[0]?.token ?? null,
    }
  },

  // ── Client accounts ──
  // Proof of identity = one of their bookings' manage token AND its booking ID.
  // The booking ID is only shown to the client (confirmation screen) and staff —
  // a phone + last name lookup is NOT enough, or anyone knowing those could
  // claim someone's visit history. Login name = the booking email.
  /** "Claim my credits" page (/book/claim?t=<manage token>&code=<booking ID>, linked from the confirmation email). */
  async 'claim-info'(admin, body) {
    const settings = await loadSettings(admin)
    const appt = await loadByToken(admin, body.token)
    const code = String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!code || code !== appt.booking_code) throw new PublicError(404, 'Booking not found.')
    const summary = summarize(appt, new Map(), await allTechNames(admin), settings.taxRate)
    return {
      salonName: settings.salonName, brand: publicBrand(settings.brand),
      tracking: { gtmId: settings.gtmId, currency: settings.currency },
      googleEnabled: googleOn(settings),
      firstName: String(appt.customer_name ?? '').trim().split(/\s+/)[0] || '',
      email: appt.customer_email || '',
      date: summary.date, start: summary.start,
      hasAccount: appt.client_id ? await hasAccount(admin, appt.client_id) : false,
      expired: !claimable(appt),
      mismatch: !(await bookingEmailMatchesClient(admin, appt)),
      ...claimFor(settings, summary),
    }
  },

  async 'account-create'(admin, body, req) {
    const ipKey = `account:${clientIp(req)}`
    if (await overLimit(admin, ipKey, ACCOUNT_LIMIT)) throw new PublicError(429, 'Too many attempts. Please try again later.')
    await recordHit(admin, ipKey)
    const appt = await loadByToken(admin, body.token)
    const code = String(body.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!code || code !== appt.booking_code) {
      throw new PublicError(403, 'To create an account, look up your booking with its booking ID.', 'NEED_CODE')
    }
    if (!appt.client_id) throw new PublicError(400, 'We could not link this booking to a client. Please call the salon.')
    if (!claimable(appt)) throw new PublicError(410, 'This link has expired. Please log in, or ask the salon to send you an invite.', 'EXPIRED')
    if (!(await bookingEmailMatchesClient(admin, appt))) throw new PublicError(403, 'You may already be a client here. Please ask the salon to send you an invite to create your account.', 'MISMATCH')
    const password = String(body.password ?? '')
    if (password.length < PASSWORD_MIN) throw new PublicError(400, `Please use at least ${PASSWORD_MIN} characters.`)
    if (password.length > 200) throw new PublicError(400, 'That password is too long.')
    if (await hasAccount(admin, appt.client_id)) {
      throw new PublicError(409, 'You already have an account. Please log in, or call the salon if you forgot your password.', 'EXISTS')
    }
    const { data: client } = await admin.from('clients').select('email').eq('id', appt.client_id).maybeSingle()
    const email = normEmail(appt.customer_email || client?.email)
    if (!EMAIL_RE.test(email)) throw new PublicError(400, 'This booking has no email address. Please call the salon.')
    const weak = await passwordProblem(password, { email, name: appt.customer_name })
    if (weak) throw new PublicError(400, weak)

    const { data: acct, error } = await admin.from('client_accounts')
      .insert({ client_id: appt.client_id, email, password_hash: await hashPassword(password) })
      .select('id').single()
    if (error) {
      if (error.code === '23505') {
        throw new PublicError(409, /email/i.test(error.message)
          ? 'This email is already used by another account. Please call the salon.'
          : 'You already have an account. Please log in.', 'EXISTS')
      }
      throw new Error(`account insert: ${error.message}`)
    }
    if (body.marketingOptIn === true) await setMarketing(admin, appt.client_id, true, 'online')
    // Nobody has checked this address yet: email a code (the page asks for it under My Appointments)
    let verifyEmailSent = false
    if (accountEmailsOn(await loadSettings(admin))) {
      try { await sendAccountCode(admin, { accountId: acct.id, purpose: 'verify', email }); verifyEmailSent = true } catch (err) { console.error('[account] verify code', err) }
    }
    return { ...(await startSession(admin, acct.id, body.remember !== false)), email, verifyEmailSent }
  },

  // ── Account invites (emailed to imported clients, migration 041) ──
  async 'invite-info'(admin, body) {
    const settings = await loadSettings(admin)
    const base = { salonName: settings.salonName, brand: publicBrand(settings.brand), tracking: { gtmId: settings.gtmId, currency: settings.currency } }
    if (body.token === 'test') return { ...base, test: true }
    const inv = await loadInvite(admin, body.token)
    if (!inv) return { ...base, valid: false }
    const exists = await hasAccount(admin, inv.client_id)
    return { ...base, valid: !exists, hasAccount: exists, firstName: String(inv.client.name ?? '').trim().split(/\s+/)[0] || '', email: inv.email }
  },

  async 'account-join'(admin, body, req) {
    const ipKey = `account:${clientIp(req)}`
    if (await overLimit(admin, ipKey, ACCOUNT_LIMIT)) throw new PublicError(429, 'Too many attempts. Please try again later.')
    await recordHit(admin, ipKey)
    const inv = await loadInvite(admin, body.token)
    if (!inv) throw new PublicError(410, 'This link has expired or was already used. Please call the salon for a new one.', 'EXPIRED')
    if (await hasAccount(admin, inv.client_id)) throw new PublicError(409, 'You already have an account. Please log in.', 'EXISTS')
    const password = String(body.password ?? '')
    if (password.length < PASSWORD_MIN) throw new PublicError(400, `Please use at least ${PASSWORD_MIN} characters.`)
    if (password.length > 200) throw new PublicError(400, 'That password is too long.')
    const email = normEmail(inv.email)
    const weak = await passwordProblem(password, { email, name: inv.client.name })
    if (weak) throw new PublicError(400, weak)
    // The emailed link proves they own this inbox, so the account starts with a verified email (046)
    const hash = await hashPassword(password)
    let { data: acct, error } = await admin.from('client_accounts')
      .insert({ client_id: inv.client_id, email, password_hash: hash, email_verified_at: new Date().toISOString() })
      .select('id').single()
    if (error && /email_verified_at/.test(error.message)) { // 046 not run yet
      ;({ data: acct, error } = await admin.from('client_accounts')
        .insert({ client_id: inv.client_id, email, password_hash: hash })
        .select('id').single())
    }
    if (error) {
      if (error.code === '23505') throw new PublicError(409, 'This email is already used by another account. Please log in or call the salon.', 'EXISTS')
      throw new Error(`account insert: ${error.message}`)
    }
    await admin.from('client_invites').update({ used_at: new Date().toISOString() }).eq('client_id', inv.client_id).is('used_at', null)
    if (body.marketingOptIn === true) await setMarketing(admin, inv.client_id, true, 'online')
    return { ...(await startSession(admin, acct.id, body.remember !== false)), email }
  },

  // ── Unsubscribe from marketing emails (link in every promotion / invite) ──
  async unsubscribe(admin, body) {
    const settings = await loadSettings(admin)
    const base = { salonName: settings.salonName, brand: publicBrand(settings.brand), tracking: { gtmId: settings.gtmId, currency: settings.currency } }
    if (body.token === 'test') return { ...base, test: true }
    const client = await clientForUnsubscribe(admin, body.token)
    if (!client) return { ...base, valid: false }
    if (body.do === 'unsubscribe') await setMarketing(admin, client.id, false, 'unsubscribe')
    if (body.do === 'resubscribe') await setMarketing(admin, client.id, true, 'online')
    const { data: fresh } = await admin.from('clients').select('marketing_opt_in').eq('id', client.id).maybeSingle()
    return { ...base, valid: true, subscribed: !!fresh?.marketing_opt_in }
  },

  async 'account-login'(admin, body, req) {
    const email = normEmail(body.email)
    const ipKey = `login:${clientIp(req)}`
    const emailKey = `login-email:${email}`
    if (await overLimit(admin, ipKey, LOGIN_LIMIT) || await overLimit(admin, emailKey, LOGIN_LIMIT)) {
      throw new PublicError(429, 'Too many attempts. Please wait 15 minutes, or call the salon.')
    }
    const password = String(body.password ?? '')
    if (!EMAIL_RE.test(email) || !password) throw new PublicError(400, 'Enter your email and password.')
    const { data: acct } = await admin.from('client_accounts').select('id, password_hash').eq('email', email).maybeSingle()
    const ok = acct ? await verifyPassword(password, acct.password_hash) : (await burnPasswordCheck(password), false)
    if (!ok) {
      await Promise.all([recordHit(admin, ipKey), recordHit(admin, emailKey)])
      throw new PublicError(401, 'Wrong email or password.')
    }
    await admin.from('client_accounts').update({ last_login_at: new Date().toISOString() }).eq('id', acct.id)
    return startSession(admin, acct.id, body.remember !== false)
  },

  async 'account-logout'(admin, body) {
    if (validSessionToken(body.session)) await admin.from('client_sessions').delete().eq('token_hash', hashToken(body.session))
    return { ok: true }
  },

  /** Profile + upcoming bookings (changeable) + visit history (checked-out slips). */
  async 'account-me'(admin, body) {
    const acct = await loadSession(admin, body.session)
    const settings = await loadSettings(admin)
    const clientId = acct.client.id
    const [appts, slips, techs] = await Promise.all([
      admin.from('appointments').select('*, items:appointment_items(*)').eq('client_id', clientId)
        .in('status', ACTIVE_STATUSES).order('created_at', { ascending: false }).limit(50),
      admin.from('slips').select('id, date, total, items:slip_line_items(service_id, tech_id, service_name, tech_name, sort_order)')
        .eq('client_id', clientId).eq('is_voided', false).order('date', { ascending: false }).limit(100),
      allTechNames(admin),
    ])
    const now = Date.now()
    const upcoming = check(appts, 'appointments')
      .filter(a => (a.items ?? []).length && Math.max(...a.items.map(it => Date.parse(it.end_at))) > now)
      .sort((a, b) => firstStartMs(a) - firstStartMs(b))
      .map(a => ({ token: a.manage_token, canChange: canChange(a, settings), canCancel: canCancel(a, settings), ...summarize(a, new Map(), techs, settings.taxRate) }))
    // With email set up, visit history waits until the client has proved the address is theirs
    const emailEnabled = accountEmailsOn(settings)
    const historyLocked = emailEnabled && !acct.email_verified_at
    const history = historyLocked ? [] : check(slips, 'slips').map(s => ({
      date: s.date,
      total: Number(s.total) || 0,
      services: [...(s.items ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map(it => ({ name: it.service_name || 'Service', tech: it.tech_name || '', serviceId: it.service_id, techId: it.tech_id })),
    }))
    const catalog = await loadCatalog(admin)
    return {
      profile: profileOf(acct), upcoming, history, historyLocked, emailEnabled, cutoffHours: settings.cutoffHours,
      loyalty: settings.loyaltyOn ? { credits: Math.max(0, Number(acct.client.referral_credits) || 0), value: settings.loyaltyValue, spend: settings.loyaltySpend, goal: settings.loyaltyGoal } : null,
      // Techs a client can pick as "preferred" (the ones bookable online)
      techs: catalog.techs.map(t => ({ id: t.id, name: t.name, color: techColor(t), photoUrl: techPhoto(t) })),
    }
  },

  /** Preferred techs + marketing consent (migration 032). */
  async 'account-update'(admin, body) {
    const acct = await loadSession(admin, body.session)
    const patch = {}
    if (body.preferredTechIds !== undefined) {
      if (!Array.isArray(body.preferredTechIds)) throw new PublicError(400, 'Invalid techs.')
      const catalog = await loadCatalog(admin)
      const ids = [...new Set(body.preferredTechIds.map(String))].filter(id => catalog.techMap.has(id))
      if (ids.length > MAX_PREFERRED_TECHS) throw new PublicError(400, `Pick up to ${MAX_PREFERRED_TECHS} favourites.`)
      patch.preferred_tech_ids = ids
    }
    if (body.marketingOptIn !== undefined) {
      const optIn = body.marketingOptIn === true
      if (optIn !== !!acct.client.marketing_opt_in) {
        // CASL: keep when and where consent was given / withdrawn
        patch.marketing_opt_in = optIn
        patch.marketing_consent_at = new Date().toISOString()
        patch.marketing_consent_source = 'online'
      }
    }
    if (body.clientNotes !== undefined) {
      const note = String(body.clientNotes ?? '').trim()
      if (note.length > 500) throw new PublicError(400, 'Please keep your note under 500 characters.')
      patch.client_notes = note || null
    }
    if (body.birthday !== undefined) {
      const b = String(body.birthday ?? '').trim()
      const [mm, dd] = b.split('-').map(Number)
      const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
      if (b && !(/^\d{2}-\d{2}$/.test(b) && mm >= 1 && mm <= 12 && dd >= 1 && dd <= days[mm - 1])) throw new PublicError(400, 'Please pick a real month and day.')
      patch.birthday = b || null
    }
    if (Object.keys(patch).length) {
      const { error } = await admin.from('clients').update(patch).eq('id', acct.client.id)
      if (error && /birthday/.test(error.message)) throw new PublicError(503, "Birthdays can't be saved yet. Please ask the salon to finish updating the system.")
      if (error) throw new Error(`profile update: ${error.message}`)
    }
    const fresh = await loadSession(admin, body.session)
    return { profile: profileOf(fresh) }
  },

  /** Change password: needs the current one. Signs out every other device. */
  async 'account-password'(admin, body, req) {
    const acct = await loadSession(admin, body.session)
    const key = `password:${acct.id}`
    if (await overLimit(admin, key, LOGIN_LIMIT)) throw new PublicError(429, 'Too many attempts. Please wait 15 minutes.')
    const { data: row } = await admin.from('client_accounts').select('password_hash').eq('id', acct.id).single()
    if (!row?.password_hash) throw new PublicError(400, 'Your account signs in with Google, so there is no password to change.')
    if (!(await verifyPassword(String(body.currentPassword ?? ''), row?.password_hash))) {
      await recordHit(admin, key)
      throw new PublicError(400, 'Your current password is not right.')
    }
    const next = String(body.newPassword ?? '')
    if (next.length < PASSWORD_MIN) throw new PublicError(400, `Please use at least ${PASSWORD_MIN} characters.`)
    if (next.length > 200) throw new PublicError(400, 'That password is too long.')
    const weak = await passwordProblem(next, { email: acct.email, name: acct.client.name })
    if (weak) throw new PublicError(400, weak)
    const { error } = await admin.from('client_accounts').update({ password_hash: await hashPassword(next) }).eq('id', acct.id)
    if (error) throw new Error(`password update: ${error.message}`)
    await admin.from('client_sessions').delete().eq('account_id', acct.id).neq('token_hash', hashToken(body.session))
    await sendSecurityAlert(admin, { to: acct.email, kind: 'password_changed' })
    return { ok: true }
  },

  /** "Sign out of all devices", this one included. */
  async 'account-signout-all'(admin, body) {
    const acct = await loadSession(admin, body.session)
    await admin.from('client_sessions').delete().eq('account_id', acct.id)
    return { ok: true }
  },

  /** Deletes the online login only (password, sessions, codes). The client's record and visits stay with the salon. */
  async 'account-delete'(admin, body) {
    const acct = await loadSession(admin, body.session)
    const key = `password:${acct.id}`
    if (await overLimit(admin, key, LOGIN_LIMIT)) throw new PublicError(429, 'Too many attempts. Please wait 15 minutes.')
    const { data: row } = await admin.from('client_accounts').select('password_hash').eq('id', acct.id).single()
    // Google-only accounts have no password: being signed in is the proof
    if (row?.password_hash && !(await verifyPassword(String(body.password ?? ''), row.password_hash))) {
      await recordHit(admin, key)
      throw new PublicError(400, 'Your password is not right.')
    }
    const { error } = await admin.from('client_accounts').delete().eq('id', acct.id)
    if (error) throw new Error(`account delete: ${error.message}`)
    await sendSecurityAlert(admin, { to: acct.email, kind: 'account_deleted' })
    return { ok: true }
  },

  // ── Email verification (self-made accounts), email change, forgotten password (migration 047) ──
  async 'account-verify-send'(admin, body, req) {
    const acct = await loadSession(admin, body.session)
    if (acct.email_verified_at) return { ok: true, alreadyVerified: true }
    if (!accountEmailsOn(await loadSettings(admin))) throw new PublicError(503, 'This salon cannot send emails yet. Please call the salon.')
    const key = `verify-send:${acct.id}`
    if (await overLimit(admin, key, EMAIL_SEND_LIMIT)) throw new PublicError(429, 'Too many codes requested. Please try again in an hour.')
    await recordHit(admin, key)
    let baseUrl = null
    try { baseUrl = siteBaseUrl(req) } catch { /* no link, code only */ }
    await sendAccountCode(admin, { accountId: acct.id, purpose: 'verify', email: acct.email, baseUrl })
    return { ok: true }
  },

  /** Client asks for a verify LINK only (works even when the salon hasn\'t switched on account security emails; needs email sending set up). */
  async 'account-verify-link-send'(admin, body, req) {
    const acct = await loadSession(admin, body.session)
    if (acct.email_verified_at) return { ok: true, alreadyVerified: true }
    if (!emailConfigured()) throw new PublicError(503, 'This salon cannot send emails yet. Please call the salon.')
    const key = `verify-send:${acct.id}`
    if (await overLimit(admin, key, EMAIL_SEND_LIMIT)) throw new PublicError(429, 'Too many requests. Please try again in an hour.')
    await recordHit(admin, key)
    const settings = await loadSettings(admin)
    const token = await issueVerifyLink(admin, acct.id, acct.email)
    await sendClientEmail({ to: acct.email, salonName: settings.salonName, ...verifyLinkEmail({ salonName: settings.salonName, url: `${siteBaseUrl(req)}/book/verify?t=${encodeURIComponent(token)}` }) })
    return { ok: true }
  },

  /** /book/verify?t=<token>: the one-tap link from the verify email. No login needed; the token is the proof. */
  async 'account-verify-link'(admin, body) {
    const settings = await loadSettings(admin)
    const base = { salonName: settings.salonName, brand: publicBrand(settings.brand) }
    const t = String(body.token ?? '')
    const gone = new PublicError(400, 'This link has expired or was already used. Sign in and ask for a new one, or ask the salon.', 'LINK_GONE')
    if (!validSessionToken(t)) throw gone
    const { data: row } = await admin.from('client_email_tokens').select('*, account:client_accounts(id, email, email_verified_at)')
      .eq('purpose', 'verifylink').eq('secret_hash', hashToken(t)).maybeSingle()
    if (!row?.account) throw gone
    if (row.account.email_verified_at && row.account.email === row.email) return { ...base, ok: true, already: true }
    if (row.used_at || Date.parse(row.expires_at) < Date.now() || row.account.email !== row.email) throw gone
    const { data: claimed } = await admin.from('client_email_tokens').update({ used_at: new Date().toISOString() }).eq('id', row.id).is('used_at', null).select('id')
    if (!claimed?.length) throw gone
    const { error } = await admin.from('client_accounts').update({ email_verified_at: new Date().toISOString() }).eq('id', row.account.id)
    if (error) throw new Error(`verify: ${error.message}`)
    return { ...base, ok: true }
  },

  async 'account-verify'(admin, body) {
    const acct = await loadSession(admin, body.session)
    if (acct.email_verified_at) return { profile: profileOf(acct) }
    const row = await consumeCode(admin, acct.id, 'verify', body.code)
    if (row.email !== acct.email) throw new PublicError(400, 'That code was for a different email. Please ask for a new one.', 'CODE_EXPIRED')
    const { error } = await admin.from('client_accounts').update({ email_verified_at: new Date().toISOString() }).eq('id', acct.id)
    if (error) throw new Error(`verify: ${error.message}`)
    return { profile: profileOf(await loadSession(admin, body.session)) }
  },

  /** Step 1 of changing the login email: password + new address, a code goes to the NEW address. */
  async 'account-email-change'(admin, body) {
    const acct = await loadSession(admin, body.session)
    if (!accountEmailsOn(await loadSettings(admin))) throw new PublicError(503, 'This salon cannot send emails yet. Please call the salon.')
    const pwKey = `password:${acct.id}`
    if (await overLimit(admin, pwKey, LOGIN_LIMIT)) throw new PublicError(429, 'Too many attempts. Please wait 15 minutes.')
    const { data: row } = await admin.from('client_accounts').select('password_hash').eq('id', acct.id).single()
    if (!row?.password_hash) throw new PublicError(400, 'Your login is your Google account, so the email cannot be changed here. Please call the salon.')
    if (!(await verifyPassword(String(body.password ?? ''), row?.password_hash))) {
      await recordHit(admin, pwKey)
      throw new PublicError(400, 'Your password is not right.')
    }
    const email = normEmail(body.newEmail)
    if (!EMAIL_RE.test(email)) throw new PublicError(400, 'Please enter a valid email address.')
    if (email === acct.email) throw new PublicError(400, 'That is already your email address.')
    const { data: taken } = await admin.from('client_accounts').select('id').eq('email', email).maybeSingle()
    if (taken) throw new PublicError(400, 'That email address cannot be used. Please try another.')
    const key = `email-change:${acct.id}`
    if (await overLimit(admin, key, EMAIL_SEND_LIMIT)) throw new PublicError(429, 'Too many codes requested. Please try again in an hour.')
    await recordHit(admin, key)
    await sendAccountCode(admin, { accountId: acct.id, purpose: 'change', email })
    return { ok: true, email }
  },

  /** Step 2: the code from the new inbox. Swaps the login email AND the client's email on file. */
  async 'account-email-confirm'(admin, body) {
    const acct = await loadSession(admin, body.session)
    const row = await consumeCode(admin, acct.id, 'change', body.code)
    const { error } = await admin.from('client_accounts')
      .update({ email: row.email, email_verified_at: new Date().toISOString() }).eq('id', acct.id)
    if (error) {
      if (error.code === '23505') throw new PublicError(409, 'That email address cannot be used. Please try another.')
      throw new Error(`email change: ${error.message}`)
    }
    // Consent was given for the old address, so it is switched off (CASL)
    await admin.from('clients').update({ email: row.email, marketing_opt_in: false }).eq('id', acct.client.id)
    await sendSecurityAlert(admin, { to: acct.email, kind: 'email_changed', newEmail: row.email })
    return { profile: profileOf(await loadSession(admin, body.session)) }
  },

  /** "Forgot password": emails a one-hour link to the account's own address. Always answers the same. */
  async 'account-forgot'(admin, body, req) {
    const email = normEmail(body.email)
    if (!EMAIL_RE.test(email)) throw new PublicError(400, 'Please enter your email address.')
    if (!accountEmailsOn(await loadSettings(admin))) return { ok: true, emailed: false }
    const ipKey = `forgot:${clientIp(req)}`
    const emailKey = `forgot-email:${email}`
    if (await overLimit(admin, ipKey, FORGOT_IP_LIMIT) || await overLimit(admin, emailKey, FORGOT_EMAIL_LIMIT)) {
      throw new PublicError(429, 'Too many requests. Please try again in an hour, or call the salon.')
    }
    await Promise.all([recordHit(admin, ipKey), recordHit(admin, emailKey)])
    const { data: acct } = await admin.from('client_accounts').select('id, email').eq('email', email).maybeSingle()
    const base = siteBaseUrl(req)
    if (acct && base) {
      const settings = await loadSettings(admin)
      const token = await issueEmailToken(admin, { accountId: acct.id, purpose: 'reset', email: acct.email })
      await sendClientEmail({ to: acct.email, salonName: settings.salonName,
        ...resetEmail({ salonName: settings.salonName, url: `${base}/book/reset?t=${token}` }) })
    }
    return { ok: true, emailed: true }
  },

  async 'account-reset-info'(admin, body) {
    const settings = await loadSettings(admin)
    const base = { salonName: settings.salonName, brand: publicBrand(settings.brand), tracking: { gtmId: settings.gtmId, currency: settings.currency } }
    if (body.token === 'test') return { ...base, test: true }
    const row = await loadResetRow(admin, body.token)
    return { ...base, valid: !!row, email: row?.account?.email ?? '' }
  },

  async 'account-reset'(admin, body, req) {
    const ipKey = `reset:${clientIp(req)}`
    if (await overLimit(admin, ipKey, ACCOUNT_LIMIT)) throw new PublicError(429, 'Too many attempts. Please try again later.')
    await recordHit(admin, ipKey)
    const row = await loadResetRow(admin, body.token)
    if (!row) throw new PublicError(410, 'This link has expired or was already used. Please ask for a new one.', 'EXPIRED')
    const password = String(body.password ?? '')
    if (password.length < PASSWORD_MIN) throw new PublicError(400, `Please use at least ${PASSWORD_MIN} characters.`)
    if (password.length > 200) throw new PublicError(400, 'That password is too long.')
    const weak = await passwordProblem(password, { email: row.account.email, name: row.account.client?.name })
    if (weak) throw new PublicError(400, weak)
    const { data: claimed } = await admin.from('client_email_tokens').update({ used_at: new Date().toISOString() })
      .eq('id', row.id).is('used_at', null).select('id')
    if (!claimed?.length) throw new PublicError(410, 'This link has expired or was already used. Please ask for a new one.', 'EXPIRED')
    // Opening a link sent to the account's address also proves the address is theirs
    const patch = { password_hash: await hashPassword(password) }
    if (!row.account.email_verified_at) patch.email_verified_at = new Date().toISOString()
    const { error } = await admin.from('client_accounts').update(patch).eq('id', row.account_id)
    if (error) throw new Error(`reset: ${error.message}`)
    await admin.from('client_sessions').delete().eq('account_id', row.account_id)
    await sendSecurityAlert(admin, { to: row.account.email, kind: 'password_changed' })
    return startSession(admin, row.account_id, body.remember !== false)
  },

  async 'request-change'(admin, body, req) {
    const settings = await loadSettings(admin)
    const ipKey = `change:${clientIp(req)}`
    if (!(await isStaff(admin, req)) && await overLimit(admin, ipKey, CHANGE_LIMIT)) {
      throw new PublicError(429, 'Too many requests from this device. Please call the salon.')
    }
    const appt = await loadByToken(admin, body.token)
    if (!['pending', 'booked'].includes(appt.status) || Math.max(...appt.items.map(it => Date.parse(it.end_at))) < Date.now()) {
      throw new PublicError(403, 'This booking can no longer be changed. Please call the salon.')
    }
    const message = String(body.message ?? '').replace(/\s+/g, ' ').trim()
    if (message.length < 3) throw new PublicError(400, 'Please tell us what you would like to change.')
    if (message.length > CHANGE_MAX_CHARS) throw new PublicError(400, `Please keep it under ${CHANGE_MAX_CHARS} characters.`)

    const at = new Date().toISOString()
    const { error } = await admin.from('appointments').update({
      change_request: message, change_requested_at: at,
      change_request_handled_at: null, change_request_handled_by: null,
      seen_by_staff: false,
    }).eq('id', appt.id)
    if (error) throw new Error(error.message)
    await recordHit(admin, ipKey)
    await notifyStaff(settings, 'staff_change', {
      subject: `Change request — ${appt.customer_name || 'booking'}${appt.booking_code ? ` (${appt.booking_code})` : ''}`,
      text: [
        `Client: ${appt.customer_name || 'N/A'}`,
        `Phone: ${appt.customer_phone || 'N/A'}`,
        `Email: ${appt.customer_email || 'N/A'}`,
        `Booking ID: ${appt.booking_code ?? 'N/A'}`,
        '',
        'Requested change:',
        message,
      ].join('\n'),
      replyTo: appt.customer_email || undefined,
    })
    return { changeRequest: { message, at } }
  },

  async cancel(admin, body, req) {
    const settings = await loadSettings(admin)
    const appt = await loadForChange(admin, body)
    if (appt.status === 'cancelled') return { ok: true }
    if (!canCancel(appt, settings)) {
      throw new PublicError(403, `Bookings can only be cancelled online up to ${settings.cutoffHours} hours before. Please call the salon.`)
    }
    const lateCancel = !canChange(appt, settings) // inside the notice window (owner allows cancelling any time)
    const { error } = await admin.from('appointments').update({
      status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by_customer: true,
      cancel_reason: 'Cancelled by client online', seen_by_staff: false,
    }).eq('id', appt.id)
    if (error) throw new Error(error.message)
    await admin.from('promo_codes').update({ appointment_id: null }).eq('appointment_id', appt.id).is('redeemed_at', null) // frees the offer
    await notifyStaff(settings, 'staff_cancel', {
      subject: `Cancelled — ${appt.customer_name || 'booking'}${appt.booking_code ? ` (${appt.booking_code})` : ''}`,
      text: [
        `Client: ${appt.customer_name || 'N/A'}`,
        `Phone: ${appt.customer_phone || 'N/A'}`,
        `Email: ${appt.customer_email || 'N/A'}`,
        `Booking ID: ${appt.booking_code ?? 'N/A'}`,
        '',
        lateCancel ? `Cancelled by client online, inside the ${settings.cutoffHours}-hour notice window. The time is open again.` : 'Cancelled by client online.',
      ].join('\n'),
      replyTo: appt.customer_email || undefined,
    })
    await notifyClient(settings, 'client_cancel', appt.customer_email, buildClientEmail({
      kind: 'cancelled', summary: summarize(appt, new Map(), new Map(), settings.taxRate), appt, salon: salonFor(settings),
    }))
    await wl.kick(admin, [apptDate(appt)], req) // the time is open again: tell the waitlist
    return { ok: true }
  },

  /** Self check-in page (/checkin): is it on, and the salon's look. */
  async 'checkin-config'(admin) {
    const settings = await loadSettings(admin)
    return { enabled: settings.checkinOn, salonName: settings.salonName, brand: publicBrand(settings.brand), phone: settings.phone || null, earlyMin: CHECKIN_EARLY_MIN }
  },

  /**
   * "I'm here": phone + first name find today's booking and mark it arrived (calendar + Checkout "In progress" show it).
   * Only today's bookings, from CHECKIN_EARLY_MIN before the start until the visit would be over. Reveals only the
   * time and who it is with. Wrong tries count toward a per-device limit.
   */
  async checkin(admin, body, req) {
    const settings = await loadSettings(admin)
    if (!settings.checkinOn) throw new PublicError(403, 'Self check-in is not available right now. Please see the front desk.')
    const ipKey = `checkin:${clientIp(req)}`
    if (!(await isStaff(admin, req)) && await overLimit(admin, ipKey, CHECKIN_LIMIT)) throw new PublicError(429, 'Too many tries. Please see the front desk.')
    const digits = phoneDigits(body.phone)
    const first = normName(body.firstName).split(' ')[0]
    if (digits.length < 6 || !first) throw new PublicError(400, 'Enter your phone number and first name.')
    const today = utcToSalon(new Date()).date
    const { data: dayItems } = await admin.from('appointment_items').select('appointment_id')
      .gte('start_at', salonToUtc(today, 0).toISOString()).lt('start_at', salonToUtc(today, 1440).toISOString()).eq('active', true).limit(3000)
    const ids = [...new Set((dayItems ?? []).map(i => i.appointment_id))]
    const mine = []
    for (let i = 0; i < ids.length; i += 200) {
      const rows = check(await admin.from('appointments').select('*, items:appointment_items(*)').in('id', ids.slice(i, i + 200)).in('status', ['pending', 'booked', 'arrived']), 'checkin')
      for (const a of rows) {
        if (phoneDigits(a.customer_phone) === digits && normName(a.customer_name).split(' ')[0] === first) mine.push(a)
      }
    }
    const techs = await allTechNames(admin)
    const now = Date.now()
    const results = []
    for (const a of mine) {
      const items = (a.items ?? []).filter(it => it.active !== false)
      if (!items.length) continue
      const startMs = Math.min(...items.map(it => Date.parse(it.start_at)))
      const endMs = Math.max(...items.map(it => Date.parse(it.end_at)))
      if (now > endMs) continue
      const time = utcToSalon(new Date(startMs)).minutes
      if (a.status === 'pending') { results.push({ state: 'pending', time }); continue }
      if (now < startMs - CHECKIN_EARLY_MIN * 60000) { results.push({ state: 'early', time, from: utcToSalon(new Date(startMs - CHECKIN_EARLY_MIN * 60000)).minutes }); continue }
      const withNames = [...new Set(items.filter(it => !it.flexible).map(it => techs.get(it.tech_id)?.name).filter(Boolean))]
      if (a.status === 'booked') {
        let upd = await admin.from('appointments').update({ status: 'arrived', arrived_at: new Date().toISOString() }).eq('id', a.id).eq('status', 'booked')
        if (upd.error && /arrived_at/.test(upd.error.message ?? '')) upd = await admin.from('appointments').update({ status: 'arrived' }).eq('id', a.id).eq('status', 'booked')
        if (upd.error) throw new Error(`checkin: ${upd.error.message}`)
      }
      results.push({ state: a.status === 'arrived' ? 'already' : 'ok', time, techs: withNames })
    }
    if (!results.length) {
      await recordHit(admin, ipKey)
      throw new PublicError(404, "We couldn't find a booking for you today with that phone number and first name. Please see the front desk.")
    }
    return { results, firstName: nameCase(first) }
  },

  async 'reschedule-availability'(admin, body) {
    const settings = await loadSettings(admin)
    if (!settings.enabled) throw new PublicError(403, 'Online booking is not available right now. Please call the salon.', 'CLOSED')
    const appt = await loadForChange(admin, body)
    if (!canChange(appt, settings)) throw new PublicError(403, 'This booking can no longer be changed online. Please call the salon.')
    const catalog = await loadCatalog(admin)
    const guests = guestsFromAppointment(appt, catalog)
    return slotsResponse(admin, catalog, settings, guests, body, appt.id, validMaxStay(body.maxStay, guests))
  },

  async reschedule(admin, body, req) {
    const settings = await loadSettings(admin)
    if (!settings.enabled) throw new PublicError(403, 'Online booking is not available right now. Please call the salon.', 'CLOSED')
    const appt = await loadForChange(admin, body)
    if (!canChange(appt, settings)) throw new PublicError(403, 'This booking can no longer be changed online. Please call the salon.')
    const date = validDate(body.date)
    if (!date) throw new PublicError(400, 'Please pick a date.')
    const catalog = await loadCatalog(admin)
    const guests = guestsFromAppointment(appt, catalog)
    const assignment = await planAt(admin, catalog, settings, guests, date, body.start, appt.id, validMaxStay(body.maxStay, guests))
    const oldDate = apptDate(appt)

    // Swap items safely: switch old ones off → insert new → delete old
    const oldIds = appt.items.map(i => i.id)
    await admin.from('appointment_items').update({ active: false }).in('id', oldIds)
    const rows = itemRows(appt.id, guests, assignment, date, settings.flexAny)
    await applyMoves(admin, assignment.moves, catalog.techMap)
    const ins = await insertItems(admin, rows)
    if (ins.error) {
      await admin.from('appointment_items').update({ active: true }).in('id', oldIds)
      if (ins.error.code === '23P01') throw new PublicError(409, 'Sorry, that time was just taken. Please pick another time.', 'TAKEN')
      throw new Error(`reschedule insert: ${ins.error.message}`)
    }
    await admin.from('appointment_items').delete().in('id', oldIds)
    await admin.from('appointments').update({ seen_by_staff: false }).eq('id', appt.id)
    const techs = await allTechNames(admin)
    const summary = summarize({ ...appt, items: rows }, new Map(), techs, settings.taxRate)
    await notifyStaff(settings, 'staff_reschedule', {
      subject: `Rescheduled — ${appt.customer_name || 'booking'}${appt.booking_code ? ` (${appt.booking_code})` : ''}`,
      text: emailBodyFor(summary, appt),
      replyTo: appt.customer_email || undefined,
    })
    await notifyClient(settings, 'client_reschedule', appt.customer_email, buildClientEmail({
      kind: 'rescheduled', summary, appt, salon: salonFor(settings), baseUrl: siteBaseUrl(req),
      claim: appt.client_id && !(await hasAccount(admin, appt.client_id)) && await bookingEmailMatchesClient(admin, appt) ? claimFor(settings, summary) : null,
    }))
    if (oldDate) await wl.kick(admin, [oldDate], req) // their old time is open: tell the waitlist
    // The caller already proved the booking ID (loadForChange), so it's fine to return it
    return { token: appt.manage_token, canChange: true, canCancel: true, ...summary }
  },
}

async function slotsResponse(admin, catalog, settings, guests, body, excludeApptId, maxStay = 0) {
  const w = bookingWindow(settings)
  let from = validDate(body.from) ?? w.today
  if (from < w.today) from = w.today
  const days = Math.min(MAX_RANGE_DAYS, Math.max(1, num(body.days, 7)))
  const to = [addDays(from, days - 1), w.lastDate].sort()[0]
  if (from > w.lastDate) return { slots: {}, nextAvailable: null, lastDate: w.lastDate }
  const slots = await computeSlots(admin, catalog, settings, guests, from, to, w, excludeApptId, maxStay)
  const any = Object.values(slots).some(s => s.length)
  const nextAvailable = any ? null : await findNextAvailable(admin, catalog, settings, guests, to, w, excludeApptId, maxStay)
  return { slots, nextAvailable, lastDate: w.lastDate }
}

// ── Entry point ─────────────────────────────────────────────────────────────
// ── Continue with Google (browser redirects, so GET): ?google=start → Google → /api/booking?code&state ──
// Signed up with Google from a booking: Google has proved this inbox is theirs, so it replaces the (unchecked)
// email typed when booking, on the client record and their upcoming bookings. A changed address switches
// marketing consent off (consent was given for the old one), like a staff email change.
async function useGoogleEmail(admin, clientId, email) {
  try {
    const { data: c } = await admin.from('clients').select('email').eq('id', clientId).maybeSingle()
    if (!c || normEmail(c.email ?? '') === normEmail(email)) return
    await admin.from('clients').update({ email, marketing_opt_in: false }).eq('id', clientId)
    await admin.from('appointments').update({ customer_email: email }).eq('client_id', clientId).in('status', ['pending', 'booked'])
  } catch (err) { console.error('[google] email update', err) }
}

async function googleAccountFor(admin, g, hintClientId = null) {
  const now = new Date().toISOString()
  const verifiedPatch = { google_sub: g.sub, email_verified_at: now }
  const link = async (id, patch) => {
    let { error } = await admin.from('client_accounts').update(patch).eq('id', id)
    if (error && /email_verified_at/.test(error.message)) { // 046 not run yet
      const { email_verified_at: _drop, ...rest } = patch
      ;({ error } = await admin.from('client_accounts').update(rest).eq('id', id))
    }
    if (error) throw new Error(`google link: ${error.message}`)
  }
  let { data: acct } = await admin.from('client_accounts').select('id').eq('google_sub', g.sub).maybeSingle()
  if (acct) return acct.id
  let byEmail = await admin.from('client_accounts').select('id, google_sub, email_verified_at').eq('email', g.email).maybeSingle()
  if (byEmail.error && /email_verified_at/.test(byEmail.error.message)) { // 046 not run yet: nobody is verified
    byEmail = await admin.from('client_accounts').select('id, google_sub').eq('email', g.email).maybeSingle()
  }
  // A failed lookup must never look like "no account yet" (that tried to create a duplicate login)
  if (byEmail.error) throw new Error(`google account lookup: ${byEmail.error.message}`)
  acct = byEmail.data
  if (acct) {
    if (acct.google_sub) return null // that login already belongs to a different Google account
    // Google has just proved they own this inbox. If nobody had verified it before, whoever set the
    // old password may not be the owner: drop it (they use Google, or "forgot password") and sign out other devices.
    if (!acct.email_verified_at) {
      await link(acct.id, { ...verifiedPatch, password_hash: null })
      await admin.from('client_sessions').delete().eq('account_id', acct.id)
    } else {
      await link(acct.id, verifiedPatch)
    }
    return acct.id
  }
  // No account yet: use the client record with this email (no account of its own), else make a new one
  const like = g.email.replace(/[\\%_]/g, '\\$&')
  const { data: found } = await admin.from('clients').select('id, name').ilike('email', like)
  const free = []
  for (const c of check({ data: found }, 'clients')) if (!(await hasAccount(admin, c.id))) free.push(c)
  const clientId = hintClientId
    ?? (free.length === 1 ? free[0].id : free.find(c => sameName(c.name, g.name))?.id)
    ?? await insertClient(admin, { name: g.name || g.email.split('@')[0], phone: '', email: g.email })
  let { data: created, error } = await admin.from('client_accounts')
    .insert({ client_id: clientId, email: g.email, password_hash: null, google_sub: g.sub, email_verified_at: now }).select('id').single()
  if (error && /email_verified_at/.test(error.message)) {
    ;({ data: created, error } = await admin.from('client_accounts')
      .insert({ client_id: clientId, email: g.email, password_hash: null, google_sub: g.sub }).select('id').single())
  }
  if (error) throw new Error(`google account insert: ${error.message}`)
  return created.id
}

async function googleRedirect(admin, req, res) {
  const url = new URL(req.url ?? '/', 'http://x')
  const q = url.searchParams
  const base = siteBaseUrl(req)
  const go = to => { res.statusCode = 302; res.setHeader('Location', to); res.end() }
  if (!base) return res.status(400).json({ error: 'Bad request' })
  const secure = base.startsWith('https:')
  try {
    if (q.get('google') === 'start') {
      if (!googleOn(await loadSettings(admin))) return go(failUrl(base, 'off'))
      const ipKey = `google:${clientIp(req)}`
      if (await overLimit(admin, ipKey, ACCOUNT_LIMIT)) return go(failUrl(base, 'busy'))
      await recordHit(admin, ipKey)
      const state = newState()
      res.setHeader('Set-Cookie', [
        stateCookie(state, q.get('remember') !== '0', { secure }),
        ctxCookie(cleanCtx({ token: q.get('token'), code: q.get('code'), back: q.get('back') }), { secure }),
      ])
      return go(buildAuthUrl({ clientId: process.env.GOOGLE_CLIENT_ID.trim(), baseUrl: base, state }))
    }
    if (q.get('code') || q.get('error')) {
      const saved = readStateCookie(req.headers?.cookie)
      res.setHeader('Set-Cookie', [clearStateCookie({ secure }), clearCtxCookie({ secure })])
      const ctx = readCtxCookie(req.headers?.cookie)
      if (!saved || saved.state !== q.get('state')) return go(failUrl(base, 'expired'))
      if (q.get('error') || !googleOn(await loadSettings(admin))) return go(failUrl(base, q.get('error') ? 'cancelled' : 'off'))
      const clientId = process.env.GOOGLE_CLIENT_ID.trim()
      const r = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: q.get('code'), client_id: clientId, client_secret: process.env.GOOGLE_CLIENT_SECRET.trim(),
          redirect_uri: redirectUri(base), grant_type: 'authorization_code',
        }),
      })
      const tok = await r.json().catch(() => ({}))
      const g = r.ok ? readIdToken(tok.id_token, clientId) : null
      if (!g) return go(failUrl(base, 'failed'))
      // Signing up right after a booking: the booking's token + ID prove the visit is theirs, so the new
      // account is attached to that booking's client even if their Google email differs from the booking's.
      let hint = null
      if (ctx.link) {
        const appt = await loadByToken(admin, ctx.link.token).catch(() => null)
        const code = String(appt?.booking_code ?? '').toUpperCase()
        if (appt?.client_id && code === ctx.link.code && claimable(appt) && !(await hasAccount(admin, appt.client_id))
          && await bookingEmailMatchesClient(admin, appt)) hint = appt.client_id
      }
      const accountId = await googleAccountFor(admin, g, hint)
      if (!accountId) return go(failUrl(base, 'taken'))
      if (hint) await useGoogleEmail(admin, hint, g.email)
      await admin.from('client_accounts').update({ last_login_at: new Date().toISOString() }).eq('id', accountId)
      return go(landingUrl(base, { ...(await startSession(admin, accountId, saved.remember)), back: ctx.back }))
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[booking] google', err)
    return go(failUrl(base, 'failed'))
  }
}

// "Add to calendar" from the confirmation email: GET /api/booking?ics=<manage token> -> one-event .ics
async function icsFile(admin, token, res) {
  try {
    const appt = await loadByToken(admin, String(token))
    if (['cancelled', 'declined'].includes(appt.status) || !(appt.items ?? []).length) return res.status(404).send('This booking is no longer active.')
    const settings = await loadSettings(admin)
    const items = [...appt.items].sort((a, b) => a.start_at.localeCompare(b.start_at))
    const techs = await allTechNames(admin)
    const who = [...new Set(items.filter(i => !i.flexible).map(i => techs.get(i.tech_id)?.name).filter(Boolean))]
    const text = buildIcs({
      uid: `${appt.booking_code || appt.id}@booking`,
      title: `${[...new Set(items.map(i => i.service_name))].join(', ')}${who.length ? ` with ${who.join(', ')}` : ''} - ${settings.salonName}`,
      start: new Date(items[0].start_at),
      end: new Date(items.reduce((m, i) => (i.end_at > m ? i.end_at : m), items[0].end_at)),
      location: [settings.salonName, settings.address].filter(Boolean).join(', '),
      description: appt.booking_code ? `Booking ID: ${appt.booking_code}` : '',
    })
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="appointment.ics"')
    return res.status(200).send(text)
  } catch (err) {
    if (err instanceof PublicError) return res.status(404).send('Booking not found.')
    console.error('[booking] ics', err)
    return res.status(500).send('Something went wrong.')
  }
}

/** /api/booking?review=<token>: record the first open and send the client to the salon's review page (set in Clients -> Reviews). */
async function reviewRedirect(admin, token, res) {
  try {
    if (!UUID_RE.test(String(token))) return res.status(404).send('Link not found.')
    const { data: row } = await admin.from('review_requests').select('id, opened_at').eq('token', token).maybeSingle()
    const { data: set } = await admin.from('app_settings').select('value').eq('key', 'review_google_url').maybeSingle()
    const url = String(set?.value ?? '').trim()
    if (!row || !/^https:\/\/\S+$/i.test(url)) return res.status(404).send('Link not found.')
    if (!row.opened_at) await admin.from('review_requests').update({ opened_at: new Date().toISOString() }).eq('id', row.id)
    res.statusCode = 302
    res.setHeader('Location', url)
    return res.end()
  } catch (err) {
    console.error('[booking] review redirect', err)
    return res.status(500).send('Something went wrong.')
  }
}

export function createBookingHandler(getAdmin) {
  return async function bookingHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method === 'GET') {
      const ics = req.query?.ics ?? new URL(req.url ?? '/', 'http://x').searchParams.get('ics')
      if (ics) return icsFile(getAdmin(), ics, res)
      // Review-request email button: note that it was opened, then go to the salon's own Google review page
      const review = req.query?.review ?? new URL(req.url ?? '/', 'http://x').searchParams.get('review')
      if (review) return reviewRedirect(getAdmin(), review, res)
      return googleRedirect(getAdmin(), req, res)
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    // RFC 8058 one-click unsubscribe: the mail app POSTs to ?unsubscribe=<token>
    const oneClick = req.query?.unsubscribe ?? new URL(req.url ?? '/', 'http://x').searchParams.get('unsubscribe')
    if (oneClick) {
      try {
        const client = await clientForUnsubscribe(getAdmin(), oneClick)
        if (client) await setMarketing(getAdmin(), client.id, false, 'unsubscribe')
        return res.status(200).json({ ok: true })
      } catch (err) {
        console.error('[booking] one-click unsubscribe', err)
        return res.status(500).json({ error: 'Something went wrong.' })
      }
    }
    let body = req.body ?? {}
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }
    const fn = actions[body.action]
    if (!fn) return res.status(400).json({ error: 'Unknown action' })
    try {
      const result = await fn(getAdmin(), body, req)
      return res.status(200).json(result)
    } catch (err) {
      if (err instanceof PublicError) return res.status(err.status).json({ error: err.message, code: err.code })
      console.error('[booking]', body.action, err)
      return res.status(500).json({ error: 'Something went wrong. Please try again, or call the salon.' })
    }
  }
}
