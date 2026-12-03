// Clients → Email clients: shared, pure bits used by the owner's page
// (pages/ClientEmail.jsx) and the email builder (api/_lib/marketingEmail.mjs).

export const SUBJECT_MAX = 150
export const BUTTON_LABEL_MAX = 40
export const MAIL_BATCH = 100 // clients per send request (one Resend batch call)

/** Default "create your online account" invite; {salon} and {first name} are filled per client. */
export const INVITE_DEFAULTS = {
  subject: 'Your online account at {salon}',
  body: '<p>Hi {first name},</p><p>You can now book your appointments with us online, any time. Create your account to see your upcoming appointments and visit history, and to book faster next time.</p>',
  buttonLabel: 'Create my account',
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const lower = e => String(e ?? '').trim().toLowerCase()

/** Keep the first client per email address (one email per address). */
function onePerEmail(clients) {
  const seen = new Set()
  return clients.filter(c => { const e = lower(c.email); if (seen.has(e)) return false; seen.add(e); return true })
}

/** Clients who may get promotions: opted in + a valid email. */
export function promoAudience(clients) {
  return onePerEmail(clients.filter(c => c.marketing_opt_in === true && EMAIL_RE.test(lower(c.email))))
}

/**
 * Clients who may get an account invite: a valid email, no online account yet,
 * and they never unsubscribed. withAccounts = Set of client ids.
 */
export function inviteAudience(clients, withAccounts) {
  return onePerEmail(clients.filter(c =>
    EMAIL_RE.test(lower(c.email)) && !withAccounts?.has(c.id) && c.marketing_consent_source !== 'unsubscribe'))
}
