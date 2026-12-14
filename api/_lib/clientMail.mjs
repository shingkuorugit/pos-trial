// ─────────────────────────────────────────────────────────────────────────────
// Clients → Email clients (owner only): promotions to opted-in clients, and a
// one-off "create your online account" invite for imported clients.
// Vercel: api/client-mail.mjs · local dev: mounted in server/index.js.
//
// The page picks the recipients, but this server re-checks every one of them
// against the database before sending (opted in / has an email / no account
// yet / didn't unsubscribe), so the browser can never widen the audience.
// Sending goes in batches of ≤100 (one Resend batch call per request); the page
// calls `send` repeatedly and shows progress.
// ─────────────────────────────────────────────────────────────────────────────
import { sendEmailBatch, emailConfigured } from './email.mjs'
import { siteBaseUrl, safeUrl } from './clientEmail.mjs'
import { buildPromoEmail, buildInviteEmail, firstNameOf, SUBJECT_MAX, BUTTON_LABEL_MAX, INVITE_DEFAULTS } from './marketingEmail.mjs'
import { newSessionToken, hashToken, normEmail } from './clientAuth.mjs'
import { issueVerifyLink, onlineMenu } from './booking.mjs'
import { verifyLinkEmail } from './accountEmail.mjs'
import { sendClientEmail } from './email.mjs'
import { parseNotifyEmails } from '../../client/src/utils/notifyEmails.mjs'
import { utcToSalon, addDays } from '../../client/src/utils/schedule.mjs'
import {
  pickRebookClients, fillRebook, weeksBetween, cleanAfterDays, REBOOK_DEFAULT_SUBJECT, REBOOK_DEFAULT_MESSAGE, REBOOK_WINDOW_DAYS,
} from '../../client/src/utils/rebookAuto.mjs'
import { visitToItems, visitTech, rebookLink } from '../../client/src/utils/rebook.mjs'
import { sanitizeRich, richIsEmpty } from '../../client/src/utils/richText.mjs'

import { MAIL_BATCH as BATCH_SIZE } from '../../client/src/utils/clientMail.mjs'
export const INVITE_DAYS = 30
const PROMO_BUTTON = 'Book with this offer'

/** The online promo the owner built with this email (optional). Throws a plain message when something is off. */
function cleanPromo(raw) {
  if (!raw) return null
  const name = String(raw.name ?? '').trim().slice(0, 80)
  const type = raw.discountType === 'amount' ? 'amount' : 'percent'
  const value = Math.round((Number(raw.discountValue) || 0) * 100) / 100
  if (!name) throw new HttpError(400, 'Give the promo a name.')
  if (!(value > 0)) throw new HttpError(400, 'Enter how much the promo takes off.')
  if (type === 'percent' && value > 100) throw new HttpError(400, 'A percent promo can\'t be more than 100%.')
  const categories = [...new Set((Array.isArray(raw.categories) ? raw.categories : []).map(c => String(c).trim()).filter(Boolean))].slice(0, 60)
  const validDays = Math.max(1, Math.min(365, Math.floor(Number(raw.validDays) || 14)))
  return { name, discount_type: type, discount_value: value, categories, valid_days: validDays, allow_loyalty_stack: raw.allowLoyaltyStack === true, allow_front_desk: raw.allowFrontDesk === true }
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export async function verifyOwner(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return null
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return null
  const { data: profile } = await admin.from('user_profiles').select('role, name').eq('id', user.id).single()
  if (profile?.role !== 'owner') return null
  return { id: user.id, name: profile.name || 'Owner', email: user.email }
}

/**
 * Is this the owner's real password? Checked by Supabase Auth itself (never stored or logged here), so an open session
 * on its own isn't enough to email every client. Supabase rate-limits wrong guesses.
 */
async function checkOwnerPassword(owner, password) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!owner.email || !password || typeof password !== 'string' || password.length > 200) return false
  try {
    const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key },
      body: JSON.stringify({ email: owner.email, password }),
    })
    return r.ok
  } catch { return false }
}

/** Heads-up to the owner (login email + notification addresses) that a send started: if it wasn't them, it's the alarm. Best effort, awaited. */
async function tellOwnerCampaignStarted(salon, owner, { kind, subject, planned }) {
  const to = [...new Set([owner.email, ...salon.notifyEmails].filter(Boolean).map(e => e.toLowerCase()))]
  const when = new Date().toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })
  const text = [
    `A client email send just started for ${salon.name}.`,
    '',
    `Type: ${kind === 'invite' ? 'Online account invite' : 'Promotion'}`,
    `Subject: ${subject || '(invite)'}`,
    `Clients selected: ${planned}`,
    `Started by: ${owner.name}${owner.email ? ` (${owner.email})` : ''}`,
    `When: ${when} (Toronto)`,
    '',
    'If this was not you, change the owner password right away (and your Supabase / Resend passwords) and tell your IT person.',
  ].join('\n')
  for (const addr of to) {
    try { await sendClientEmail({ to: addr, salonName: salon.name, subject: `Email to clients started: ${subject || 'invite'}`, text }) } catch { /* best effort */ }
  }
}

/**
 * One sign-up invite for one client, sent by front desk from checkout right after the email was typed in (same email, 30-day link,
 * unsubscribe footer and eligibility checks as Clients -> Email clients). Creating the account from that link verifies the email.
 * Returns { ok, reason? }: not_eligible (no valid email / already has an account / unsubscribed / email used by another login), recent (sent in the last 5 min).
 */
export async function sendAccountInvite(admin, req, clientId) {
  const salon = await loadSalon(admin)
  checkReady(salon)
  const rows = await eligible(admin, 'invite', [clientId])
  if (!rows.length) return { ok: false, reason: 'not_eligible' }
  const c = rows[0]
  const { data: last } = await admin.from('clients').select('account_invited_at').eq('id', clientId).maybeSingle()
  if (last?.account_invited_at && Date.now() - Date.parse(last.account_invited_at) < 5 * 60000) return { ok: false, reason: 'recent' }
  const base = siteBaseUrl(req)
  const tokens = await tokensFor(admin, [c.id])
  const unsub = unsubscribeLinks(base, tokens.get(c.id))
  const token = newSessionToken()
  const client = { name: c.name, email: normEmail(c.email) }
  const ins = await admin.from('client_invites').insert({ token_hash: hashToken(token), client_id: c.id, email: client.email, expires_at: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString() })
  if (ins.error) throw new Error(`invite: ${ins.error.message}`)
  const msg = { subject: INVITE_DEFAULTS.subject, body: INVITE_DEFAULTS.body }
  const email = buildInviteEmail({ msg, client, salon, inviteUrl: `${base}/book/join?t=${encodeURIComponent(token)}`, unsubscribeUrl: unsub.url, days: INVITE_DAYS })
  const r = await sendEmailBatch({ fromName: salon.name, emails: [{ to: client.email, ...email, headers: unsub.headers, replyTo: salon.replyTo }] })
  if (!r.ok) { await admin.from('client_invites').delete().eq('token_hash', hashToken(token)); return { ok: false, reason: 'send_failed' } }
  await admin.from('clients').update({ account_invited_at: new Date().toISOString() }).eq('id', c.id)
  return { ok: true }
}

export const REVIEW_DEFAULT_MESSAGE = 'Hi {first name}, thank you for visiting {salon}! If you enjoyed your visit, a quick Google review helps us a lot. It only takes a minute.'
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/**
 * Ask one visit's client for a Google review (Clients -> Reviews). Used by the owner's buttons (source 'manual').
 * Returns { ok, reason? }.
 */
export async function sendReviewRequest(admin, { slipId, source = 'manual', req, sentBy = '' }) {
  const { data: rows } = await admin.from('app_settings').select('key, value').in('key', ['review_google_url', 'review_message'])
  const s = Object.fromEntries((rows ?? []).map(r => [r.key, r.value]))
  const reviewUrl = safeUrl(s.review_google_url)
  if (!reviewUrl) return { ok: false, reason: 'no_url' }
  const salon = await loadSalon(admin)
  checkReady(salon)
  const { data: slip } = await admin.from('slips').select('id, client_id, is_voided').eq('id', slipId).maybeSingle()
  if (!slip || slip.is_voided || !slip.client_id) return { ok: false, reason: 'no_client' }
  const { data: client } = await admin.from('clients').select('id, name, email, marketing_consent_source').eq('id', slip.client_id).maybeSingle()
  if (!client || !EMAIL_RE.test(normEmail(client.email))) return { ok: false, reason: 'no_email' }
  if (client.marketing_consent_source === 'unsubscribe') return { ok: false, reason: 'unsubscribed' }
  const { data: existing } = await admin.from('review_requests').select('id').eq('slip_id', slip.id).maybeSingle()
  if (existing) return { ok: false, reason: 'already' }
  const { data: row, error } = await admin.from('review_requests').insert({ slip_id: slip.id, client_id: client.id, source, sent_by_name: sentBy || null }).select('id, token').single()
  if (error) throw new Error(`review insert: ${error.message}`)
  const base = siteBaseUrl(req)
  const tokens = await tokensFor(admin, [client.id])
  const unsub = unsubscribeLinks(base, tokens.get(client.id))
  const text = String(s.review_message || REVIEW_DEFAULT_MESSAGE)
  const body = sanitizeRich(text.split(/\n{2,}/).map(p => `<p>${escHtml(p.trim()).replace(/\n/g, '<br>')}</p>`).join(''))
  const msg = { subject: `How was your visit to ${salon.name}?`, body, buttonLabel: 'Leave a review', buttonUrl: `${base}/api/booking?review=${row.token}` }
  const email = buildPromoEmail({ msg, client: { name: client.name, email: normEmail(client.email) }, salon, unsubscribeUrl: unsub.url })
  const r = await sendEmailBatch({ fromName: salon.name, emails: [{ to: normEmail(client.email), ...email, headers: unsub.headers, replyTo: salon.replyTo }] })
  if (!r.ok) { await admin.from('review_requests').delete().eq('id', row.id); return { ok: false, reason: 'send_failed' } }
  return { ok: true }
}

/**
 * Automatic rebook emails (migration 072, Clients -> Rebook). Called by any signed-in staff device (api/notify `rebook-tick`)
 * and no more than once a day: the day is claimed in app_settings.rebook_last_run first. It only runs between 9am and 8pm
 * salon time, when the owner switch is on, email + address + online booking are set up. Marketing under CASL: opted-in clients,
 * plus (owner switch) clients who visited recently (implied consent); never anyone who unsubscribed; every email has the
 * salon address and an unsubscribe link. `preview: true` only lists who would get one (owner page), sends nothing.
 */
export async function runRebook(admin, req, { preview = false } = {}) {
  const { data: setRows, error: setErr } = await admin.from('app_settings').select('key, value')
  if (setErr) throw new Error(`settings: ${setErr.message}`)
  const s = Object.fromEntries((setRows ?? []).map(r => [r.key, r.value]))
  const z = utcToSalon(new Date())
  const today = z.date
  if (!preview) {
    if (s.rebook_enabled !== 'true') return { ran: false, reason: 'off' }
    if (z.minutes < 9 * 60 || z.minutes > 20 * 60) return { ran: false, reason: 'hours' }
    if (s.rebook_last_run === today) return { ran: false, reason: 'done' }
    if (!emailConfigured() || s.booking_enabled !== 'true' || !String(s.salon_address ?? '').trim()) return { ran: false, reason: 'not_ready' }
    // Claim the day first, so two devices opening the app together don't both send
    await admin.from('app_settings').upsert({ key: 'rebook_last_run', value: today }, { onConflict: 'key' })
  }
  const afterDays = cleanAfterDays(s.rebook_after_days)
  const from = addDays(today, -(afterDays + REBOOK_WINDOW_DAYS))
  const visits = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await admin.from('slips').select('id, client_id, date').eq('is_voided', false).not('client_id', 'is', null).gte('date', from).order('date').range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(`visits: ${error.message}`)
    visits.push(...data.map(r => ({ clientId: r.client_id, date: r.date, slipId: r.id })))
    if (data.length < 1000) break
  }
  const ids = [...new Set(visits.map(v => v.clientId))]
  const clients = new Map()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin.from('clients').select('id, name, email, marketing_opt_in, marketing_consent_source').in('id', ids.slice(i, i + 200))
    if (error) throw new Error(`clients: ${error.message}`)
    for (const c of data ?? []) clients.set(c.id, c)
  }
  // Clients with a booking still ahead (they already have a next visit)
  const { data: items } = await admin.from('appointment_items').select('appointment_id').gt('start_at', new Date().toISOString()).eq('active', true).limit(5000)
  const apptIds = [...new Set((items ?? []).map(i => i.appointment_id))]
  const upcoming = new Set()
  for (let i = 0; i < apptIds.length; i += 200) {
    const { data } = await admin.from('appointments').select('client_id').in('id', apptIds.slice(i, i + 200)).in('status', ['pending', 'booked', 'arrived'])
    for (const a of data ?? []) if (a.client_id) upcoming.add(a.client_id)
  }
  const sentQ = await admin.from('rebook_sends').select('client_id, visit_date, sent_at').gte('sent_at', `${from}T00:00:00Z`)
  if (sentQ.error) {
    if (preview) return { migrated: false, picked: [], afterDays }
    await admin.from('app_settings').upsert({ key: 'rebook_last_run', value: '' }, { onConflict: 'key' })
    return { ran: false, reason: 'not_ready' }
  }
  const sent = (sentQ.data ?? []).map(r => ({ clientId: r.client_id, visitDate: r.visit_date, sentDate: String(r.sent_at).slice(0, 10) }))
  const picked = pickRebookClients({ visits, clients, upcoming, sent, today, afterDays, includeAll: s.rebook_include_all === 'true' })
  if (preview) return { migrated: true, picked, afterDays, today }
  if (!picked.length) return { ran: true, sent: 0 }

  // What each of them had last time, so the button rebooks the same services (and tech) in a few taps
  const menu = await onlineMenu(admin, req)
  if (!menu.enabled) { await admin.from('app_settings').upsert({ key: 'rebook_last_run', value: '' }, { onConflict: 'key' }); return { ran: false, reason: 'not_ready' } }
  const { data: lineRows } = await admin.from('slip_line_items').select('slip_id, service_id, tech_id, created_at').in('slip_id', picked.map(p => p.slipId).filter(Boolean)).order('created_at')
  const linesBySlip = new Map()
  for (const l of lineRows ?? []) linesBySlip.set(l.slip_id, [...(linesBySlip.get(l.slip_id) ?? []), { serviceId: l.service_id, techId: l.tech_id }])
  const salon = await loadSalon(admin)
  const base = siteBaseUrl(req)
  const tokens = await tokensFor(admin, picked.map(p => p.clientId))
  const subjectT = String(s.rebook_subject ?? '').trim() || REBOOK_DEFAULT_SUBJECT
  const messageT = String(s.rebook_message ?? '').trim() || REBOOK_DEFAULT_MESSAGE
  const emails = picked.map(p => {
    const lines = linesBySlip.get(p.slipId) ?? []
    const items = visitToItems(lines, menu.services)
    const techId = visitTech(lines, items, menu.techs)
    const service = items.map(it => menu.services.find(x => x.id === it.mainId)?.name).filter(Boolean).slice(0, 2).join(' and ') || 'visit'
    const vals = { first: firstNameOf(p.name), salon: salon.name, weeks: weeksBetween(p.visitDate, today), service }
    const text = fillRebook(messageT, vals)
    const body = sanitizeRich(text.split(/\n{2,}/).map(par => `<p>${escHtml(par.trim()).replace(/\n/g, '<br>')}</p>`).join(''))
    const unsub = unsubscribeLinks(base, tokens.get(p.clientId))
    const msg = {
      subject: fillRebook(subjectT, vals), body, buttonLabel: 'Book your next visit', buttonUrl: `${base}${rebookLink({ items, techId })}`,
      reason: p.implied ? `You're getting this email because you visited ${salon.name} recently.` : undefined,
    }
    const email = buildPromoEmail({ msg, client: { name: p.name, email: p.email }, salon, unsubscribeUrl: unsub.url })
    return { to: normEmail(p.email), ...email, headers: unsub.headers, replyTo: salon.replyTo }
  })
  const r = await sendEmailBatch({ fromName: salon.name, emails })
  if (!r.ok) {
    await admin.from('app_settings').upsert({ key: 'rebook_last_run', value: '' }, { onConflict: 'key' }) // try again at the next opportunity
    return { ran: true, sent: 0, reason: 'send_failed' }
  }
  await admin.from('rebook_sends').upsert(picked.map(p => ({ client_id: p.clientId, visit_date: p.visitDate, implied: p.implied })), { onConflict: 'client_id,visit_date', ignoreDuplicates: true })
  return { ran: true, sent: emails.length }
}

async function loadSalon(admin) {
  const { data: rows, error } = await admin.from('app_settings').select('key, value')
  if (error) throw new Error(`settings: ${error.message}`)
  const s = Object.fromEntries((rows ?? []).map(r => [r.key, r.value]))
  return {
    name: s.salon_name || 'Nail Salon',
    address: String(s.salon_address ?? '').trim(),
    mapsUrl: s.salon_maps_url,
    contactEmail: String(s.legal_contact_email ?? '').trim(),
    contactPhone: String(s.legal_contact_phone ?? '').trim(),
    logoUrl: s.salon_logo_url,
    websiteUrl: s.salon_website_url,
    websiteLabel: s.salon_website_label,
    brandColor: s.brand_color,
    notifyEmails: parseNotifyEmails(s.notify_emails),
    replyTo: String(s.legal_contact_email ?? '').trim() || parseNotifyEmails(s.notify_emails)[0] || undefined,
  }
}

/** Owner's message, cleaned. Promotions need a subject and some text. */
function cleanMessage(body, kind) {
  const msg = {
    subject: String(body.subject ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, SUBJECT_MAX),
    body: sanitizeRich(body.body),
    buttonLabel: String(body.buttonLabel ?? '').trim().slice(0, BUTTON_LABEL_MAX),
    buttonUrl: safeUrl(body.buttonUrl),
  }
  if (kind === 'promo') {
    if (!msg.subject) throw new HttpError(400, 'Add a subject.')
    if (richIsEmpty(msg.body)) throw new HttpError(400, 'Write a message.')
    if (msg.buttonLabel && !msg.buttonUrl) throw new HttpError(400, 'The button needs a web address starting with https://')
  }
  return msg
}

function checkReady(salon) {
  if (!emailConfigured()) throw new HttpError(400, 'Email sending isn\'t set up for this salon yet (ask IT to add the Resend settings).')
  if (!salon.address) throw new HttpError(400, 'Add your salon\'s address first (Settings → Emails → Set up email details). Anti-spam law requires it in every email.')
}

/** Unsubscribe tokens for these clients (created the first time they're emailed). */
async function tokensFor(admin, ids) {
  if (!ids.length) return new Map()
  const ins = await admin.from('client_marketing_tokens').upsert(ids.map(client_id => ({ client_id })), { onConflict: 'client_id', ignoreDuplicates: true })
  if (ins.error) throw new Error(`tokens: ${ins.error.message}`)
  const { data, error } = await admin.from('client_marketing_tokens').select('client_id, token').in('client_id', ids)
  if (error) throw new Error(`tokens: ${error.message}`)
  return new Map(data.map(r => [r.client_id, r.token]))
}

function unsubscribeLinks(base, token) {
  const page = `${base}/book/unsubscribe?t=${encodeURIComponent(token)}`
  const oneClick = `${base}/api/booking?unsubscribe=${encodeURIComponent(token)}`
  return {
    url: page,
    // RFC 8058 one-click unsubscribe (the mail app's own "Unsubscribe" button)
    headers: { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

/** Which of these clients may get this kind of email (re-checked here, never trusted from the page). */
async function eligible(admin, kind, ids) {
  const { data, error } = await admin.from('clients')
    .select('id, name, email, marketing_opt_in, marketing_consent_source').in('id', ids)
  if (error) throw new Error(`clients: ${error.message}`)
  let rows = (data ?? []).filter(c => EMAIL_RE.test(normEmail(c.email)))
  if (kind === 'promo') rows = rows.filter(c => c.marketing_opt_in === true)
  if (kind === 'invite') {
    rows = rows.filter(c => c.marketing_consent_source !== 'unsubscribe')
    const { data: accts, error: e2 } = await admin.from('client_accounts').select('client_id, email').in('client_id', rows.map(c => c.id))
    if (e2) throw new Error(`accounts: ${e2.message}`)
    const has = new Set((accts ?? []).map(a => a.client_id))
    rows = rows.filter(c => !has.has(c.id))
    // An email already used as someone's login can't be used for another account
    const emails = rows.map(c => normEmail(c.email))
    if (emails.length) {
      const { data: taken } = await admin.from('client_accounts').select('email').in('email', emails)
      const t = new Set((taken ?? []).map(a => a.email))
      rows = rows.filter(c => !t.has(normEmail(c.email)))
    }
  }
  // Two clients sharing one address get one email
  const seen = new Set()
  return rows.filter(c => { const e = normEmail(c.email); if (seen.has(e)) return false; seen.add(e); return true })
}

const REVIEW_REASONS = {
  no_url: 'Add your Google review link in the review settings first.',
  no_client: 'This visit has no client on it.',
  no_email: 'This client has no valid email address.',
  unsubscribed: 'This client unsubscribed from emails.',
  already: 'A review request was already sent for this visit.',
  too_soon: 'This client was asked recently.',
  send_failed: 'The email could not be sent. Please try again later.',
}

const actions = {
  /** Owner: ask this visit's client for a Google review. */
  async 'review-send'(admin, body, req, owner) {
    const r = await sendReviewRequest(admin, { slipId: String(body.slipId ?? ''), source: 'manual', req, sentBy: owner.name })
    if (!r.ok) throw new HttpError(r.reason === 'send_failed' ? 502 : 400, REVIEW_REASONS[r.reason] ?? 'Could not send.')
    return { ok: true }
  },

  /** The send window asks for the password first; this tells it whether it was right. */
  async 'check-password'(admin, body, req, owner) {
    if (!(await checkOwnerPassword(owner, body.password))) throw new HttpError(403, 'That password is not right.')
    return { ok: true }
  },

  /** Owner: email this client a one-tap "verify my email" link (their online account's address). */
  async 'verify-link'(admin, body, req) {
    if (!emailConfigured()) throw new HttpError(400, 'Email sending isn\'t set up for this salon yet (ask IT to add the Resend settings).')
    const clientId = String(body.clientId ?? '')
    const { data: acct, error } = await admin.from('client_accounts').select('id, email, email_verified_at').eq('client_id', clientId).maybeSingle()
    if (error) throw new Error(`account: ${error.message}`)
    if (!acct) throw new HttpError(404, 'This client has no online account to verify.')
    if (acct.email_verified_at) throw new HttpError(409, 'This email is already verified.')
    // One link a minute per account, so the button can't be used to flood an inbox
    const { data: recent } = await admin.from('client_email_tokens').select('created_at').eq('account_id', acct.id).eq('purpose', 'verifylink').order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (recent && Date.now() - Date.parse(recent.created_at) < 60000) throw new HttpError(429, 'A link was just sent. Please wait a minute before sending another.')
    const salon = await loadSalon(admin)
    const token = await issueVerifyLink(admin, acct.id, acct.email)
    const url = `${siteBaseUrl(req)}/book/verify?t=${encodeURIComponent(token)}`
    const r = await sendClientEmail({ to: acct.email, salonName: salon.name, ...verifyLinkEmail({ salonName: salon.name, url }) })
    if (r && r.ok === false) throw new HttpError(502, 'The email could not be sent. Please try again later.')
    return { sentTo: acct.email }
  },

  /** Owner: who would get a rebook email if it ran today (sends nothing). */
  async 'rebook-preview'(admin, body, req) {
    const r = await runRebook(admin, req, { preview: true })
    const salon = await loadSalon(admin)
    const { data: hist } = await admin.from('rebook_sends').select('visit_date, implied, sent_at, client:clients(name)').order('sent_at', { ascending: false }).limit(30)
    return {
      migrated: r.migrated !== false, afterDays: r.afterDays, today: r.today ?? null,
      total: r.picked.length, implied: r.picked.filter(p => p.implied).length,
      list: r.picked.slice(0, 30).map(p => ({ name: p.name, visitDate: p.visitDate, implied: p.implied })),
      history: (hist ?? []).map(h => ({ name: h.client?.name ?? '', visitDate: h.visit_date, sentAt: h.sent_at, implied: h.implied })),
      ready: { email: emailConfigured(), address: !!salon.address },
    }
  },

  /** Owner: send the rebook email (with sample details) to the owner's own login email. */
  async 'rebook-test'(admin, body, req, owner) {
    const salon = await loadSalon(admin)
    checkReady(salon)
    if (!owner.email) throw new HttpError(400, 'Your login has no email address to send a test to.')
    const subjectT = String(body.subject ?? '').trim().slice(0, SUBJECT_MAX) || REBOOK_DEFAULT_SUBJECT
    const messageT = String(body.message ?? '').trim().slice(0, 2000) || REBOOK_DEFAULT_MESSAGE
    const vals = { first: firstNameOf(owner.name), salon: salon.name, weeks: 4, service: 'Gel Manicure' }
    const text = fillRebook(messageT, vals)
    const base = siteBaseUrl(req)
    const unsub = unsubscribeLinks(base, 'test')
    const msg = { subject: fillRebook(subjectT, vals), body: sanitizeRich(text.split(/\n{2,}/).map(par => `<p>${escHtml(par.trim()).replace(/\n/g, '<br>')}</p>`).join('')), buttonLabel: 'Book your next visit', buttonUrl: `${base}/book` }
    const email = buildPromoEmail({ msg, client: { name: owner.name, email: owner.email }, salon, unsubscribeUrl: unsub.url })
    const r = await sendEmailBatch({ fromName: salon.name, emails: [{ to: owner.email, ...email, subject: `[Test] ${email.subject}`, replyTo: salon.replyTo }] })
    if (!r.ok) throw new HttpError(502, 'The test email could not be sent. Please try again later.')
    return { sentTo: owner.email }
  },

  /** Can this salon send, and what's missing? */
  async status(admin) {
    const salon = await loadSalon(admin)
    return { configured: emailConfigured(), hasAddress: !!salon.address, salonName: salon.name, inviteDays: INVITE_DAYS }
  },

  /** Send the message to the owner's own login email, as a client would see it. */
  async test(admin, body, req, owner) {
    const kind = body.kind === 'invite' ? 'invite' : 'promo'
    const salon = await loadSalon(admin)
    checkReady(salon)
    const msg = cleanMessage(body, kind)
    if (!owner.email) throw new HttpError(400, 'Your login has no email address to send a test to.')
    const base = siteBaseUrl(req)
    const unsub = unsubscribeLinks(base, 'test')
    const client = { name: owner.name, email: owner.email }
    const email = kind === 'promo'
      ? buildPromoEmail({ msg, client, salon, unsubscribeUrl: unsub.url })
      : buildInviteEmail({ msg, client, salon, inviteUrl: `${base}/book/join?t=test`, unsubscribeUrl: unsub.url, days: INVITE_DAYS })
    const r = await sendEmailBatch({ fromName: salon.name, emails: [{ to: owner.email, ...email, subject: `[Test] ${email.subject}`, replyTo: salon.replyTo }] })
    if (!r.ok) throw new HttpError(502, 'The test email could not be sent. Please try again later.')
    return { sentTo: owner.email }
  },

  /** Create the send record (once per send), before the batches go out. */
  async start(admin, body, req, owner) {
    const kind = body.kind === 'invite' ? 'invite' : 'promo'
    const salon = await loadSalon(admin)
    checkReady(salon)
    if (!(await checkOwnerPassword(owner, body.password))) throw new HttpError(403, 'That password is not right. Nothing was sent.')
    const msg = cleanMessage(body, kind)
    const promo = kind === 'promo' ? cleanPromo(body.promo) : null
    const planned = Math.max(0, Math.min(100000, Math.floor(Number(body.plannedCount) || 0)))
    if (!planned) throw new HttpError(400, 'No clients selected.')
    const { data, error } = await admin.from('email_campaigns').insert({
      kind, subject: msg.subject || '(invite)', body: msg.body,
      button_label: msg.buttonLabel || null, button_url: msg.buttonUrl || null,
      created_by: owner.id, created_by_name: owner.name, planned_count: planned,
    }).select('id').single()
    if (error) throw new Error(`campaign insert: ${error.message}`)
    if (promo) {
      const p = await admin.from('online_promos').insert({ ...promo, campaign_id: data.id })
      if (p.error) { await admin.from('email_campaigns').delete().eq('id', data.id); throw new Error(`promo insert: ${p.error.message}`) }
    }
    await tellOwnerCampaignStarted(salon, owner, { kind, subject: msg.subject, planned })
    return { campaignId: data.id }
  },

  /** One batch (≤100 client ids) of a started send. The message comes from the saved record. */
  async send(admin, body, req) {
    const { data: camp, error } = await admin.from('email_campaigns').select('*').eq('id', String(body.campaignId ?? '')).maybeSingle()
    if (error) throw new Error(`campaign: ${error.message}`)
    if (!camp) throw new HttpError(404, 'This send was not found.')
    // A send can only be continued for 12 hours after it was started with the password; an old one can't be revived
    if (Date.now() - Date.parse(camp.created_at) > 12 * 3600000) throw new HttpError(400, 'This send is too old to continue. Please start a new one.')
    const ids = [...new Set((Array.isArray(body.clientIds) ? body.clientIds : []).map(String))]
    if (!ids.length) return { sent: 0, skipped: 0 }
    if (ids.length > BATCH_SIZE) throw new HttpError(400, `At most ${BATCH_SIZE} clients per batch.`)

    const salon = await loadSalon(admin)
    checkReady(salon)
    const msg = { subject: camp.subject, body: camp.body, buttonLabel: camp.button_label, buttonUrl: camp.button_url }
    const { data: promo } = camp.kind === 'promo' ? await admin.from('online_promos').select('*').eq('campaign_id', camp.id).maybeSingle() : { data: null }
    let rows = await eligible(admin, camp.kind, ids)
    // One personal code per client per promo: someone who already has one (a resumed send) is skipped, never given a second
    if (promo && rows.length) {
      const { data: have } = await admin.from('promo_codes').select('client_id').eq('promo_id', promo.id).in('client_id', rows.map(c => c.id))
      const done = new Set((have ?? []).map(r => r.client_id))
      rows = rows.filter(c => !done.has(c.id))
    }
    const base = siteBaseUrl(req)
    const tokens = await tokensFor(admin, rows.map(c => c.id))

    const invites = []
    const codes = []
    const emails = rows.map(c => {
      const unsub = unsubscribeLinks(base, tokens.get(c.id))
      const client = { name: c.name, email: normEmail(c.email) }
      if (camp.kind === 'promo') {
        let m = msg
        if (promo) {
          // A personal, single-use link: it only works through online booking, for this client
          const token = newSessionToken()
          codes.push({ promo_id: promo.id, client_id: c.id, token_hash: hashToken(token), expires_at: new Date(Date.now() + promo.valid_days * 86400000).toISOString() })
          m = { ...msg, buttonLabel: msg.buttonLabel || PROMO_BUTTON, buttonUrl: `${base}/book?promo=${encodeURIComponent(token)}` }
        }
        return { to: client.email, ...buildPromoEmail({ msg: m, client, salon, unsubscribeUrl: unsub.url }), headers: unsub.headers, replyTo: salon.replyTo }
      }
      const token = newSessionToken()
      invites.push({ token_hash: hashToken(token), client_id: c.id, email: client.email, expires_at: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString() })
      const inviteUrl = `${base}/book/join?t=${encodeURIComponent(token)}`
      return { to: client.email, ...buildInviteEmail({ msg, client, salon, inviteUrl, unsubscribeUrl: unsub.url, days: INVITE_DAYS }), headers: unsub.headers, replyTo: salon.replyTo }
    })

    if (invites.length) {
      const ins = await admin.from('client_invites').insert(invites)
      if (ins.error) throw new Error(`invites: ${ins.error.message}`)
    }
    if (codes.length) {
      const ins = await admin.from('promo_codes').insert(codes)
      if (ins.error) throw new Error(`promo codes: ${ins.error.message}`)
    }
    const r = await sendEmailBatch({ fromName: salon.name, emails })
    if (!r.ok) {
      if (codes.length) await admin.from('promo_codes').delete().in('token_hash', codes.map(i => i.token_hash))
      if (invites.length) await admin.from('client_invites').delete().in('token_hash', invites.map(i => i.token_hash))
      throw new HttpError(502, r.error === 'rate_limited'
        ? 'The email service is busy or this month\'s sending limit was reached. Nothing in this batch was sent; try again later.'
        : 'The email service refused this batch. Nothing in it was sent.')
    }
    const now = new Date().toISOString()
    if (invites.length) await admin.from('clients').update({ account_invited_at: now }).in('id', invites.map(i => i.client_id))
    const skipped = ids.length - rows.length
    await admin.from('email_campaigns').update({
      sent_count: (camp.sent_count ?? 0) + rows.length,
      skipped_count: (camp.skipped_count ?? 0) + skipped,
      last_sent_at: now,
    }).eq('id', camp.id)
    return { sent: rows.length, skipped }
  },
}

export function createClientMailHandler(getAdmin) {
  return async function clientMailHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const admin = getAdmin()
    const owner = await verifyOwner(req, admin).catch(() => null)
    if (!owner) return res.status(403).json({ error: 'Only the owner can email clients.' })
    let body = req.body ?? {}
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }
    const fn = actions[body.action]
    if (!fn) return res.status(400).json({ error: 'Unknown action.' })
    try {
      return res.status(200).json(await fn(admin, body, req, owner))
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
      console.error('[client-mail]', body.action, err)
      return res.status(500).json({ error: 'Something went wrong. Please try again.' })
    }
  }
}
