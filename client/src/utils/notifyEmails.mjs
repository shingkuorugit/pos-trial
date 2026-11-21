// Staff notification email list — app_settings.notify_emails, a JSON array of
// strings. Shared so the Admin → Settings page and the server's booking
// notifications (api/_lib/booking.mjs) always agree on what counts as valid.
// Pure, no imports — safe for both client and server.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function parseNotifyEmails(raw) {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!Array.isArray(arr)) return []
    return [...new Set(arr.filter(x => typeof x === 'string').map(x => x.trim().toLowerCase()).filter(x => EMAIL_RE.test(x)))]
  } catch {
    return []
  }
}

export function isValidEmail(s) {
  return EMAIL_RE.test(String(s ?? '').trim())
}
