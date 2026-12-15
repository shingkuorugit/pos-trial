// Automatic rebook emails: who gets one today, and the default wording. Pure (the server and the owner's page both use it).
// A client qualifies when their LAST visit was `afterDays` to `afterDays + 14` days ago (a run on a day nobody opened the
// app still catches them), they have no upcoming booking, have an email, never unsubscribed, were not already emailed
// about that visit (or at all within `afterDays`), and either ticked promotions or the owner allowed implied consent.
import { addDays } from './schedule.mjs'

export const REBOOK_DEFAULT_SUBJECT = 'Time for your next visit at {salon}?'
export const REBOOK_DEFAULT_MESSAGE = "Hi {first name}, it's been about {weeks} weeks since your {service} at {salon}. Ready for your next visit? Pick a time that suits you in a few taps."
export const REBOOK_DEFAULT_DAYS = 28
export const REBOOK_WINDOW_DAYS = 14
export const REBOOK_MAX_PER_RUN = 100
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Whole weeks between two YYYY-MM-DD dates (at least 1). */
export function weeksBetween(from, to) {
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000)
  return Math.max(1, Math.round(days / 7))
}

/** {first name} {salon} {weeks} {service} in the owner's text. Unknown values fall back to something readable. */
export function fillRebook(text, { first = '', salon = '', weeks = 4, service = 'visit' } = {}) {
  return String(text ?? '')
    .replace(/\{\s*first[ _]?name\s*\}/gi, first || 'there')
    .replace(/\{\s*salon\s*\}/gi, salon)
    .replace(/\{\s*weeks\s*\}/gi, String(weeks))
    .replace(/\{\s*service\s*\}/gi, service || 'visit')
}

export function cleanAfterDays(v) {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? Math.min(365, Math.max(7, n)) : REBOOK_DEFAULT_DAYS
}

/**
 * @param visits   [{ clientId, date, slipId }]  non-voided visits from `today - afterDays - 14` on
 * @param clients  Map clientId -> { name, email, marketing_opt_in, marketing_consent_source }
 * @param upcoming Set of clientIds with a booking still ahead
 * @param sent     [{ clientId, visitDate, sentDate }]  rebook emails already sent
 * @returns [{ clientId, visitDate, slipId, name, email, implied }] oldest visit first, at most `max`
 */
export function pickRebookClients({ visits, clients, upcoming = new Set(), sent = [], today, afterDays, includeAll = false, max = REBOOK_MAX_PER_RUN }) {
  const days = cleanAfterDays(afterDays)
  const newest = addDays(today, -days)                 // last visit on or before this day
  const oldest = addDays(today, -(days + REBOOK_WINDOW_DAYS))
  const last = new Map()
  for (const v of visits ?? []) {
    if (!v.clientId) continue
    const cur = last.get(v.clientId)
    if (!cur || v.date > cur.date) last.set(v.clientId, v)
  }
  const recentlyEmailed = new Set((sent ?? []).filter(s => s.sentDate > newest).map(s => s.clientId))
  const sameVisit = new Set((sent ?? []).map(s => `${s.clientId}:${s.visitDate}`))
  const out = []
  for (const v of last.values()) {
    if (v.date > newest || v.date < oldest) continue
    if (upcoming.has(v.clientId) || recentlyEmailed.has(v.clientId) || sameVisit.has(`${v.clientId}:${v.date}`)) continue
    const c = clients.get(v.clientId)
    if (!c || !EMAIL_RE.test(String(c.email ?? '').trim())) continue
    if (c.marketing_consent_source === 'unsubscribe') continue
    const opted = c.marketing_opt_in === true
    if (!opted && !includeAll) continue
    out.push({ clientId: v.clientId, visitDate: v.date, slipId: v.slipId ?? null, name: c.name ?? '', email: String(c.email).trim(), implied: !opted })
  }
  return out.sort((a, b) => a.visitDate.localeCompare(b.visitDate) || a.name.localeCompare(b.name)).slice(0, max)
}
