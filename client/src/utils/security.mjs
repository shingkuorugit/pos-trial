// Optional security switches (Admin → Security). Pure, so it can be tested.
// Every switch is OFF by default: simple salons are never forced into extra steps.

/** Roles that get the inactivity sign-out. The receptionist login is also the shared walk-in kiosk, so it is never timed out. */
export const IDLE_ROLES = ['owner', 'manager']
/** Roles that see masked phone/email when "hide client contact details" is on. */
export const CONTACT_HIDDEN_ROLES = ['receptionist', 'tech']
export const IDLE_CHOICES = [15, 30, 60, 120]

/** Minutes of inactivity before sign-out, or 0 = off (missing, bad or too-small values count as off). */
export function parseIdleMinutes(v) {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 5 && n <= 720 ? n : 0
}

export function contactHidden(settings, role) {
  return String(settings?.hide_client_contact ?? '').toLowerCase() === 'true' && CONTACT_HIDDEN_ROLES.includes(role)
}

/** "1 416-555-0101" → "•••-•••-0101". Nothing to show → ''. */
export function maskPhone(p) {
  const d = String(p ?? '').replace(/\D/g, '')
  return d.length >= 4 ? `•••-•••-${d.slice(-4)}` : (d ? '••••' : '')
}

/** "jane@gmail.com" → "j•••@gmail.com". */
export function maskEmailAddress(e) {
  const [u = '', d = ''] = String(e ?? '').split('@')
  if (!u && !d) return ''
  return `${u.slice(0, 1)}•••${d ? '@' + d : ''}`
}
