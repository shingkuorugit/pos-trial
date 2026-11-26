// Per-email on/off switches (Admin → Settings → Client Confirmation Emails →
// "Which emails to send"), stored as JSON in app_settings.email_prefs.
// Shared by the Admin UI, the Calendar and the server (api/_lib/booking.mjs,
// api/_lib/staffNotify.mjs) — keep it pure.
//
// Every type defaults to OFF (missing key, unknown value or no setting at all
// = off), so nothing is ever emailed by accident: the owner switches on each
// email they want. These also sit UNDER the master switches: client emails
// still need "Client Confirmation Emails" on, owner emails still need an
// address in Notification Emails.

export const EMAIL_TYPES = [
  // Emails to the owner (Notification Emails list) — online/public actions only
  { key: 'staff_book', group: 'staff' },        // new online booking
  { key: 'staff_cancel', group: 'staff' },      // client cancelled online
  { key: 'staff_reschedule', group: 'staff' },  // client rescheduled online
  { key: 'staff_change', group: 'staff' },      // client sent a change request
  // Emails to the client
  { key: 'client_confirm', group: 'client' },      // booking confirmed / request received / approved by staff
  { key: 'client_reschedule', group: 'client' },   // rescheduled (online or moved by staff)
  { key: 'client_cancel', group: 'client' },       // client cancelled online
  { key: 'client_salon_cancel', group: 'client' }, // salon cancelled or declined it
]

/** JSON string (or object) → { key: boolean } with every type present; only an explicit true is on. */
export function parseEmailPrefs(raw) {
  let obj = {}
  if (raw && typeof raw === 'object') obj = raw
  else if (typeof raw === 'string' && raw.trim()) { try { obj = JSON.parse(raw) ?? {} } catch { obj = {} } }
  const out = {}
  for (const t of EMAIL_TYPES) out[t.key] = obj?.[t.key] === true
  return out
}

export function emailTypeOn(prefs, key) {
  return parseEmailPrefs(prefs)[key] === true
}

/** Which client email type a staff action on the Calendar sends. */
export const STAFF_ACTION_EMAIL = {
  reschedule: 'client_reschedule',
  approve: 'client_confirm',
  cancel: 'client_salon_cancel',
  decline: 'client_salon_cancel',
}
