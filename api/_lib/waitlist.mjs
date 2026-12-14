// ─────────────────────────────────────────────────────────────────────────────
// Waitlist (migration 071). "Notify me if a time opens."
//   join / offer-info / claim / leave   → public actions of POST /api/booking (mounted by booking.mjs)
//   add / remove / kick                 → staff actions of POST /api/notify (staffNotify.mjs), via staffAction()
//   kick(admin, dates, req)             → look at the given days and email "Take this time" to people whose request fits
//
// Rules: only while the owner switch app_settings.waitlist_enabled is on AND email is configured. A person has at
// most one open offer at a time; at most `waitlistMaxOffers` people are offered the same time (first to press wins,
// the server re-checks the time is free). Someone who already has a later booking has it MOVED (same booking ID),
// which frees the later time and offers it on to the next person (cascade).
// booking.mjs injects what it owns (catalog, availability, booking helpers) so there is no circular import.
// ─────────────────────────────────────────────────────────────────────────────
import { createHash, randomBytes } from 'node:crypto'
import { utcToSalon, formatDateLabel, formatMinutes } from '../../client/src/utils/schedule.mjs'
import { cleanWindow, entryWantsDate, pickOfferStart, offerExpiresAt, describeWindow, datesToScan, MAX_ACTIVE_PER_EMAIL } from '../../client/src/utils/waitlist.mjs'
import { sendClientEmail, emailConfigured } from './email.mjs'
import { buildNoticeEmail } from './marketingEmail.mjs'
import { buildClientEmail, siteBaseUrl } from './clientEmail.mjs'

const JOIN_LIMIT = { max: 6, windowMin: 60 }
const MAX_OFFERS_PER_ENTRY = 10
const MAX_SENDS_PER_KICK = 25
const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/
const OPEN = ['pending', 'booked']

const sha = t => createHash('sha256').update(String(t)).digest('hex')
const newToken = () => randomBytes(24).toString('base64url')
const longDate = d => formatDateLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })

export function makeWaitlist(d) {
  const { PublicError } = d

  const on = settings => !!settings.waitlistOn && emailConfigured()

  function salonOf(settings) { return { ...d.salonFor(settings), contactPhone: settings.phone } }

  async function sendNotice(settings, to, email) {
    if (!to) return
    await sendClientEmail({ to, salonName: settings.salonName, ...email, replyTo: settings.notifyEmails?.[0] }).catch(() => {})
  }

  function guestsOf(entry, catalog, settings) {
    return d.normalizeGuests([{ name: '', lines: entry.lines }], catalog, settings)
  }
  const servicesText = guests => guests[0].lines.filter(l => !l.isAddon).map(l => l.name).join(', ')

  async function loadAppt(admin, id) {
    if (!id) return null
    const { data } = await admin.from('appointments').select('*, items:appointment_items(*)').eq('id', id).maybeSingle()
    return data ?? null
  }
  function apptStart(appt) {
    const ms = Math.min(...(appt.items ?? []).map(i => Date.parse(i.start_at)))
    if (!Number.isFinite(ms)) return null
    const z = utcToSalon(new Date(ms))
    return { date: z.date, start: z.minutes, ms }
  }

  // ── Creating an entry (client online or staff) ──
  async function createEntry(admin, settings, { lines, customer, window, source, createdBy = null, replaceApptId = null, clientId = null }) {
    const email = customer.email
    const { count } = await admin.from('waitlist_entries').select('id', { count: 'exact', head: true }).eq('customer_email', email).eq('status', 'waiting')
    if ((count ?? 0) >= MAX_ACTIVE_PER_EMAIL) throw new PublicError(429, `That email is already on ${MAX_ACTIVE_PER_EMAIL} waitlists. Please remove one first, or call the salon.`)
    const token = newToken()
    const { error } = await admin.from('waitlist_entries').insert({
      client_id: clientId, customer_name: `${customer.firstName} ${customer.lastName}`.trim(), customer_phone: customer.phone, customer_email: email,
      lines, date_from: window.dateFrom, date_to: window.dateTo, days_of_week: window.days, start_min: window.startMin, end_min: window.endMin,
      replace_appointment_id: replaceApptId, source, manage_hash: sha(token), created_by_name: createdBy,
    })
    if (error) throw new Error(`waitlist insert: ${error.message}`)
    return token
  }

  async function confirmationEmail(settings, req, { customer, guests, window, token, replacing }) {
    const base = siteBaseUrl(req)
    const entryLike = { days_of_week: window.days, start_min: window.startMin, end_min: window.endMin, date_from: window.dateFrom, date_to: window.dateTo }
    const email = buildNoticeEmail({
      subject: `You're on the waitlist — ${settings.salonName}`,
      heading: `You're on the waitlist, ${customer.firstName}`,
      lines: [
        "If a time that suits you opens up, we'll email you right away with a button to take it. The first person to press it gets the time.",
        replacing ? 'You already have a booking, so if you take an earlier time your current booking moves to it (same booking ID).' : '',
      ].filter(Boolean),
      details: [{ label: 'Services', value: servicesText(guests) }, { label: 'When you can come', value: describeWindow(entryLike) }],
      buttonLabel: 'Leave the waitlist', buttonUrl: `${base}/book/waitlist?leave=${token}`,
      salon: salonOf(settings),
    })
    await sendNotice(settings, customer.email, email)
  }

  // ── Looking for openings ──
  /** Email "Take this time" for the given dates to the people whose request fits. Never throws. Returns { sent }. */
  async function kick(admin, dates, req) {
    try {
      const settings = await d.loadSettings(admin)
      if (!settings.enabled || !on(settings)) return { sent: 0 }
      const w = d.bookingWindow(settings)
      const want = [...new Set((dates ?? []).filter(x => typeof x === 'string' && x >= w.today && x <= w.lastDate))].sort().slice(0, 14)
      if (!want.length) return { sent: 0 }
      const nowIso = new Date().toISOString()
      await admin.from('waitlist_offers').update({ status: 'expired' }).eq('status', 'sent').lt('expires_at', nowIso)
      const { data: entries } = await admin.from('waitlist_entries').select('*').eq('status', 'waiting').gte('date_to', w.today).order('created_at').limit(100)
      if (!entries?.length) return { sent: 0 }
      const catalog = await d.loadCatalog(admin)
      const base = siteBaseUrl(req)
      let sent = 0
      for (const entry of entries) {
        if (sent >= MAX_SENDS_PER_KICK) break
        const days = want.filter(x => entryWantsDate(entry, x))
        if (!days.length) continue
        const { data: live } = await admin.from('waitlist_offers').select('id').eq('entry_id', entry.id).eq('status', 'sent').gt('expires_at', nowIso).limit(1)
        if (live?.length) continue
        const { data: past } = await admin.from('waitlist_offers').select('date, start_min').eq('entry_id', entry.id)
        if ((past?.length ?? 0) >= MAX_OFFERS_PER_ENTRY) continue
        let guests
        try { guests = guestsOf(entry, catalog, settings) } catch { continue } // a service was removed
        let before = null
        let excludeId = null
        if (entry.replace_appointment_id) {
          const appt = await loadAppt(admin, entry.replace_appointment_id)
          const st = appt && OPEN.includes(appt.status) ? apptStart(appt) : null
          if (!st) { await admin.from('waitlist_entries').update({ status: 'expired' }).eq('id', entry.id); continue }
          before = { date: st.date, start: st.start }
          excludeId = appt.id
        }
        for (const day of days) {
          const slots = await d.computeSlots(admin, catalog, settings, guests, day, day, w, excludeId)
          const start = pickOfferStart(entry, day, slots[day], before, (past ?? []).filter(o => o.date === day).map(o => o.start_min))
          if (start == null) continue
          const { count: sharing } = await admin.from('waitlist_offers').select('id', { count: 'exact', head: true })
            .eq('date', day).eq('start_min', start).eq('status', 'sent').gt('expires_at', nowIso)
          if ((sharing ?? 0) >= settings.waitlistMaxOffers) continue
          const token = newToken()
          const { error } = await admin.from('waitlist_offers').insert({
            entry_id: entry.id, date: day, start_min: start, token_hash: sha(token), expires_at: offerExpiresAt(Date.now(), settings.waitlistOfferMin),
          })
          if (error) break
          const first = String(entry.customer_name).trim().split(/\s+/)[0]
          await sendNotice(settings, entry.customer_email, buildNoticeEmail({
            subject: `A time opened up — ${longDate(day)} at ${formatMinutes(start)}`,
            heading: `A time opened up, ${first}`,
            lines: [
              `You asked us to tell you if a time opened up. ${longDate(day)} at ${formatMinutes(start)} is free right now.`,
              `The first person to press the button gets it, and this offer lasts ${settings.waitlistOfferMin} minutes.`,
              before ? 'Taking it moves your current booking to this earlier time (same booking ID).' : '',
            ].filter(Boolean),
            details: [{ label: 'Services', value: servicesText(guests) }, { label: 'Time', value: `${longDate(day)} at ${formatMinutes(start)}` }],
            buttonLabel: 'Take this time', buttonUrl: `${base}/book/waitlist?t=${token}`,
            secondaryLabel: 'Not interested? Leave the waitlist', secondaryUrl: `${base}/book/waitlist?t=${token}&leave=1`,
            salon: salonOf(settings),
          }))
          sent++
          break
        }
      }
      return { sent }
    } catch (err) {
      console.error('[waitlist] kick', err)
      return { sent: 0 }
    }
  }

  /** Offers nobody pressed in time: mark them expired and offer those days to the next people. Cheap when there are none. Never throws. */
  async function recheck(admin, settings, req) {
    try {
      if (!settings.enabled || !on(settings)) return
      const { data } = await admin.from('waitlist_offers').select('date').eq('status', 'sent').lt('expires_at', new Date().toISOString()).limit(50)
      const dates = [...new Set((data ?? []).map(r => r.date))]
      if (dates.length) await kick(admin, dates, req)
    } catch (err) {
      console.error('[waitlist] recheck', err)
    }
  }

  async function loadOffer(admin, token) {
    if (!TOKEN_RE.test(String(token ?? ''))) throw new PublicError(404, 'This link is not valid.', 'GONE')
    const { data } = await admin.from('waitlist_offers').select('*, entry:waitlist_entries(*)').eq('token_hash', sha(token)).maybeSingle()
    if (!data?.entry) throw new PublicError(404, 'This link is not valid.', 'GONE')
    return data
  }

  const actions = {
    /** Client joins from /book. Body: guests (one guest), customer, dateFrom/dateTo/days/startMin/endMin, replaceToken + replaceCode (optional). */
    async 'waitlist-join'(admin, body, req) {
      const settings = await d.loadSettings(admin)
      if (!settings.enabled || !on(settings)) throw new PublicError(403, 'The waitlist is not available right now. Please call the salon.')
      if (body.website) throw new PublicError(400, 'Something went wrong. Please call the salon.')
      const ipKey = `waitlist:${d.clientIp(req)}`
      if (!(await d.isStaff(admin, req)) && await d.overLimit(admin, ipKey, JOIN_LIMIT)) throw new PublicError(429, 'Too many requests from this device. Please call the salon.')
      const catalog = await d.loadCatalog(admin)
      let guests, customer, replaceId = null
      if (body.replaceToken) {
        // A client with a booking who wants an EARLIER time: services and contact details come from that booking, which moves if they take an offer
        const appt = await d.loadForChange(admin, { token: body.replaceToken, code: body.replaceCode })
        if (!d.canChange(appt, settings)) throw new PublicError(403, 'That booking can no longer be changed online. Please call the salon.')
        const own = d.guestsFromAppointment(appt, catalog)
        if (own.length !== 1) throw new PublicError(400, 'The waitlist is for single-person bookings. Please call the salon to change a group booking.')
        guests = d.normalizeGuests([{ name: '', lines: own[0].lines.map(l => ({ serviceId: l.serviceId, techId: l.techId, asAddon: !!l.isAddon })) }], catalog, settings)
        const parts = String(appt.customer_name ?? '').trim().split(/\s+/)
        customer = d.validCustomer({ firstName: parts[0], lastName: parts.slice(1).join(' ') || parts[0], phone: appt.customer_phone, email: appt.customer_email })
        replaceId = appt.id
      } else {
        guests = d.normalizeGuests(body.guests, catalog, settings)
        if (guests.length !== 1) throw new PublicError(400, 'The waitlist is for one person at a time. Please join once for each person.')
        customer = d.validCustomer(body.customer)
      }
      const w = d.bookingWindow(settings)
      const win = cleanWindow(body, { today: w.today, lastDate: w.lastDate })
      if (!win.ok) throw new PublicError(400, win.error)
      const existing = await d.findClient(admin, { name: `${customer.firstName} ${customer.lastName}`, phone: customer.phone, email: customer.email })
      const lines = guests[0].lines.map(l => ({ serviceId: l.serviceId, techId: l.techId, asAddon: !!l.isAddon }))
      const token = await createEntry(admin, settings, { lines, customer, window: win.window, source: 'online', replaceApptId: replaceId, clientId: existing?.id ?? null })
      await d.recordHit(admin, ipKey)
      await confirmationEmail(settings, req, { customer, guests, window: win.window, token, replacing: !!replaceId })
      // A time that fits may already be free (they narrowed their request): tell them straight away
      await kick(admin, datesInRange(win.window, w), req)
      return { ok: true }
    },

    /** What an offer link shows before the person presses the button. */
    async 'waitlist-offer-info'(admin, body) {
      const offer = await loadOffer(admin, body.token)
      const settings = await d.loadSettings(admin)
      const entry = offer.entry
      // Waitlist switched off by the owner: old offer links show as expired and can't be used
      const state = !settings.enabled || !on(settings) ? 'expired'
        : offer.status === 'claimed' ? 'claimed'
        : entry.status !== 'waiting' ? 'done'
          : offer.status === 'taken' ? 'taken'
            : offer.status === 'expired' || Date.parse(offer.expires_at) < Date.now() ? 'expired' : 'open'
      let services = ''
      try { services = servicesText(guestsOf(entry, await d.loadCatalog(admin), settings)) } catch { /* service removed */ }
      return {
        state, salonName: settings.salonName, brand: d.publicBrand(settings.brand), firstName: String(entry.customer_name).trim().split(/\s+/)[0],
        date: offer.date, start: offer.start_min, services, expiresAt: offer.expires_at, replacing: !!entry.replace_appointment_id,
      }
    },

    /** The person pressed "Take this time". */
    async 'waitlist-claim'(admin, body, req) {
      const offer = await loadOffer(admin, body.token)
      const entry = offer.entry
      if (offer.status === 'claimed') throw new PublicError(409, 'You have already taken this time.', 'DONE')
      if (entry.status !== 'waiting') throw new PublicError(409, 'You are no longer on the waitlist for this request.', 'DONE')
      if (offer.status === 'taken') throw new PublicError(409, "That time was just taken. You're still on the waitlist and we'll email you if another time opens.", 'TAKEN')
      if (offer.status !== 'sent' || Date.parse(offer.expires_at) < Date.now()) throw new PublicError(410, "This offer has expired. You're still on the waitlist.", 'EXPIRED')
      // Whoever flips sent → claimed first owns this offer (guards double clicks); put it back if the booking fails
      const { data: locked } = await admin.from('waitlist_offers').update({ status: 'claimed' }).eq('id', offer.id).eq('status', 'sent').select('id')
      if (!locked?.length) throw new PublicError(409, 'This offer is no longer available.', 'GONE')
      const settings = await d.loadSettings(admin)
      const release = async status => { await admin.from('waitlist_offers').update({ status }).eq('id', offer.id) }
      let result
      try {
        if (!settings.enabled || !on(settings)) throw new PublicError(403, 'The waitlist is not available right now. Please call the salon.')
        const catalog = await d.loadCatalog(admin)
        const guests = guestsOf(entry, catalog, settings)
        const old = entry.replace_appointment_id ? await loadAppt(admin, entry.replace_appointment_id) : null
        // Their later booking moves to the earlier time. If it was cancelled meanwhile this is just a new booking; if it can no longer be changed online, stop (never leave them with two).
        if (old && OPEN.includes(old.status) && !d.canChange(old, settings)) throw new PublicError(409, "Your current booking can't be changed online any more. Please call the salon.", 'LOCKED')
        const replaceAppt = old && OPEN.includes(old.status) ? old : null
        const assignment = await d.planAt(admin, catalog, settings, guests, offer.date, offer.start_min, replaceAppt?.id ?? null)
        result = replaceAppt
          ? await moveBooking(admin, settings, catalog, guests, assignment, offer, replaceAppt, req)
          : await newBooking(admin, settings, catalog, guests, assignment, offer, entry, req)
      } catch (err) {
        if (err instanceof PublicError && err.code === 'TAKEN') {
          await release('taken')
          throw new PublicError(409, "That time was just taken by someone else. You're still on the waitlist and we'll email you if another time opens.", 'TAKEN')
        }
        await release('sent')
        throw err
      }
      await admin.from('waitlist_entries').update({ status: 'booked', booked_appointment_id: result.apptId, booked_at: new Date().toISOString() }).eq('id', entry.id)
      await admin.from('waitlist_offers').update({ status: 'expired' }).eq('entry_id', entry.id).eq('status', 'sent')
      // Others offered this exact time are told it is gone when they press, but must not be blocked from a new offer meanwhile
      await admin.from('waitlist_offers').update({ status: 'taken' }).eq('date', offer.date).eq('start_min', offer.start_min).eq('status', 'sent').neq('id', offer.id)
      if (result.freedDate) await kick(admin, [result.freedDate], req) // their old time is open: offer it to the next person
      return { summary: result.summary, token: result.token, code: result.code, moved: !!result.freedDate }
    },

    /** "Leave the waitlist": with the entry's own link token (confirmation email) or an offer's token. */
    async 'waitlist-leave'(admin, body) {
      const token = String(body.leaveToken ?? '')
      let entryId = null
      if (token) {
        if (!TOKEN_RE.test(token)) throw new PublicError(404, 'This link is not valid.')
        const { data } = await admin.from('waitlist_entries').select('id').eq('manage_hash', sha(token)).maybeSingle()
        entryId = data?.id ?? null
      } else if (body.offerToken) {
        entryId = (await loadOffer(admin, body.offerToken)).entry.id
      }
      if (!entryId) throw new PublicError(404, 'This link is not valid.')
      await admin.from('waitlist_entries').update({ status: 'cancelled' }).eq('id', entryId).eq('status', 'waiting')
      await admin.from('waitlist_offers').update({ status: 'expired' }).eq('entry_id', entryId).eq('status', 'sent')
      return { ok: true }
    },
  }

  // The claimed time becomes a brand-new booking
  async function newBooking(admin, settings, catalog, guests, assignment, offer, entry, req) {
    const total = guests.reduce((s, g) => s + g.lines.reduce((x, l) => x + l.price, 0), 0)
    const status = settings.threshold > 0 && total > settings.threshold ? 'pending' : 'booked'
    const clientId = await d.findOrCreateClient(admin, { name: entry.customer_name, phone: entry.customer_phone, email: entry.customer_email })
    const { data: appt, error } = await admin.from('appointments').insert({
      client_id: clientId, customer_name: entry.customer_name, customer_phone: entry.customer_phone, customer_email: entry.customer_email,
      status, source: 'online', total_price: total, internal_notes: 'Booked from the waitlist', seen_by_staff: false,
    }).select('*').single()
    if (error) throw new Error(`waitlist appointment insert: ${error.message}`)
    const rows = d.itemRows(appt.id, guests, assignment, offer.date, settings.flexAny)
    await d.applyMoves(admin, assignment.moves, catalog.techMap)
    const ins = await d.insertItems(admin, rows)
    if (ins.error) {
      await admin.from('appointments').delete().eq('id', appt.id)
      if (ins.error.code === '23P01') throw new PublicError(409, 'taken', 'TAKEN')
      throw new Error(`waitlist items insert: ${ins.error.message}`)
    }
    const summary = d.summarize({ ...appt, items: rows }, catalog.techMap, new Map(), settings.taxRate)
    await d.notifyStaff(settings, 'staff_book', { subject: `New booking from the waitlist — ${entry.customer_name}, ${summary.date ?? offer.date}`, text: d.emailBodyFor(summary, appt), replyTo: entry.customer_email })
    await sendNotice(settings, entry.customer_email, buildClientEmail({ kind: status === 'pending' ? 'pending' : 'confirmed', summary, appt, salon: d.salonFor(settings), baseUrl: siteBaseUrl(req), claim: null }))
    return { apptId: appt.id, summary, token: appt.manage_token, code: appt.booking_code, freedDate: null }
  }

  // The claimed time replaces the client's later booking: same appointment, new time (like the online "reschedule")
  async function moveBooking(admin, settings, catalog, guests, assignment, offer, appt, req) {
    const before = apptStart(appt)
    const oldIds = appt.items.map(i => i.id)
    await admin.from('appointment_items').update({ active: false }).in('id', oldIds)
    const rows = d.itemRows(appt.id, guests, assignment, offer.date, settings.flexAny)
    await d.applyMoves(admin, assignment.moves, catalog.techMap)
    const ins = await d.insertItems(admin, rows)
    if (ins.error) {
      await admin.from('appointment_items').update({ active: true }).in('id', oldIds)
      if (ins.error.code === '23P01') throw new PublicError(409, 'taken', 'TAKEN')
      throw new Error(`waitlist move insert: ${ins.error.message}`)
    }
    await admin.from('appointment_items').delete().in('id', oldIds)
    await admin.from('appointments').update({ seen_by_staff: false }).eq('id', appt.id)
    const techs = await d.allTechNames(admin)
    const summary = d.summarize({ ...appt, items: rows }, new Map(), techs, settings.taxRate)
    await d.notifyStaff(settings, 'staff_reschedule', { subject: `Moved from the waitlist — ${appt.customer_name || 'booking'}${appt.booking_code ? ` (${appt.booking_code})` : ''}`, text: d.emailBodyFor(summary, appt), replyTo: appt.customer_email || undefined })
    await sendNotice(settings, appt.customer_email || null, buildClientEmail({ kind: 'rescheduled', summary, appt, salon: d.salonFor(settings), baseUrl: siteBaseUrl(req), claim: null }))
    return { apptId: appt.id, summary, token: appt.manage_token, code: appt.booking_code, freedDate: before?.date ?? null }
  }

  // ── Staff (signed-in front desk, via /api/notify) ──
  const FRONT_DESK = ['owner', 'manager', 'receptionist']
  async function staffAction(admin, staff, body, req) {
    if (!FRONT_DESK.includes(staff.role)) throw new PublicError(403, 'Only front desk staff can manage the waitlist.')
    const settings = await d.loadSettings(admin)
    if (body.action === 'waitlist-kick') {
      const w = d.bookingWindow(settings)
      let dates = Array.isArray(body.dates) ? body.dates : null
      if (!dates) {
        const { data: entries } = await admin.from('waitlist_entries').select('date_from, date_to').eq('status', 'waiting').gte('date_to', w.today)
        dates = datesToScan(entries ?? [], w.today, 14)
      }
      const r = await kick(admin, dates, req)
      return { ok: true, sent: r.sent }
    }
    if (body.action === 'waitlist-recheck') {
      await recheck(admin, settings, req)
      return { ok: true }
    }
    if (body.action === 'waitlist-remove') {
      const id = String(body.id ?? '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new PublicError(400, 'Not found.')
      await admin.from('waitlist_entries').update({ status: 'cancelled' }).eq('id', id).eq('status', 'waiting')
      await admin.from('waitlist_offers').update({ status: 'expired' }).eq('entry_id', id).eq('status', 'sent')
      return { ok: true }
    }
    if (body.action === 'waitlist-add') {
      if (!on(settings)) throw new PublicError(403, 'Turn the waitlist on in Online booking settings first (email must be set up too).')
      const catalog = await d.loadCatalog(admin)
      const lines = (Array.isArray(body.lines) ? body.lines : []).map(l => ({ serviceId: l?.serviceId, techId: l?.techId || null, asAddon: false }))
      const guests = d.normalizeGuests([{ name: '', lines }], catalog, settings)
      const customer = d.validCustomer(body.customer)
      const w = d.bookingWindow(settings)
      const win = cleanWindow(body, { today: w.today, lastDate: w.lastDate })
      if (!win.ok) throw new PublicError(400, win.error)
      const existing = body.clientId ? { id: String(body.clientId) } : await d.findClient(admin, { name: `${customer.firstName} ${customer.lastName}`, phone: customer.phone, email: customer.email })
      const clean = guests[0].lines.map(l => ({ serviceId: l.serviceId, techId: l.techId, asAddon: !!l.isAddon }))
      const token = await createEntry(admin, settings, { lines: clean, customer, window: win.window, source: 'staff', createdBy: staff.name, clientId: existing?.id ?? null })
      await confirmationEmail(settings, req, { customer, guests, window: win.window, token, replacing: false })
      // If a time that fits is free right now, tell them straight away
      await kick(admin, datesInRange(win.window, w), req)
      return { ok: true }
    }
    throw new PublicError(400, 'Unknown action.')
  }

  function datesInRange(win, w) {
    const out = []
    for (let day = win.dateFrom < w.today ? w.today : win.dateFrom; day <= win.dateTo && out.length < 14; day = new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)) out.push(day)
    return out
  }

  return { actions, kick, recheck, staffAction }
}
