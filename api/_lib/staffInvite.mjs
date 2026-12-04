// ─────────────────────────────────────────────────────────────────────────────
// Staff logins by email invite (Admin → Logins & Security → Add login → Email invite).
// Vercel: api/staff-invite.mjs · local dev: mounted in server/index.js.
//
//   Owner actions (Bearer token, owner role):  status · list · create · resend · revoke · send-reset
//   Public actions (the emailed link's token): info · accept · reset-info · reset-accept
//   Password reset is owner-triggered only (no public "forgot password" form); migration 044.
//
// The owner never types a password for the person. The emailed link proves they
// own the address; they choose their own password, and only then is the login
// (auth user + user_profiles row + tech link) created. Only a SHA-256 of the
// token is stored (staff_invites, migration 043). Links work once, for 7 days.
// Public actions are rate limited per device through booking_rate_hits.
// ─────────────────────────────────────────────────────────────────────────────
import { sendEmailBatch, emailConfigured } from './email.mjs'
import { siteBaseUrl, safeUrl } from './clientEmail.mjs'
import { verifyOwner } from './clientMail.mjs'
import { accentFor } from './marketingEmail.mjs'
import { newSessionToken, hashToken, validSessionToken, weakPasswordReason, PASSWORD_MIN } from './clientAuth.mjs'

export const INVITE_DAYS = 7
export const RESET_MINUTES = 60
const RESET_PER_HOUR = 3 // reset links the owner can send for one person per hour
const ROLES = ['owner', 'manager', 'receptionist', 'tech']
const ROLE_LABEL = { owner: 'Owner', manager: 'Manager', receptionist: 'Receptionist', tech: 'Nail Tech' }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PUBLIC_LIMIT = { max: 20, windowMin: 60 } // bad/unknown links + accepts per device per hour

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

function clientIp(req) {
  const xf = req.headers['x-forwarded-for']
  const first = (Array.isArray(xf) ? xf[0] : xf || '').split(',')[0].trim()
  return first || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown'
}
async function overLimit(admin, key) {
  const since = new Date(Date.now() - PUBLIC_LIMIT.windowMin * 60000).toISOString()
  const { count } = await admin.from('booking_rate_hits').select('id', { count: 'exact', head: true }).eq('key', key).gte('created_at', since)
  return (count ?? 0) >= PUBLIC_LIMIT.max
}
const recordHit = (admin, key) => admin.from('booking_rate_hits').insert({ key }).then(() => {}, () => {})

async function loadSalon(admin) {
  const { data: rows } = await admin.from('app_settings').select('key, value')
  const s = Object.fromEntries((rows ?? []).map(r => [r.key, r.value]))
  return { name: s.salon_name || 'the salon', logoUrl: s.salon_logo_url, brandColor: s.brand_color, replyTo: undefined }
}

/** One call-to-action email (HTML + plain text) in the salon's colours. Pure. */
function linkEmail({ salon, subject, heading, name, intro, button, link, note }) {
  const accent = accentFor(salon.brandColor)
  const text = [`Hi ${name},`, '', intro, '', `${button}: ${link}`, '', note, '', `— ${salon.name}`].join('\n')
  const logo = safeUrl(salon.logoUrl)
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f9fafb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px">
  <tr><td style="padding:28px 24px 0">
    ${logo ? `<img src="${esc(logo)}" alt="${esc(salon.name)}" width="120" style="display:block;margin:0 0 14px;max-width:120px;max-height:70px;width:auto;height:auto;border:0">` : ''}
    <p style="${F};margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:${accent}">${esc(salon.name)}</p>
    <h1 style="${F};margin:0 0 14px;font-size:26px;line-height:1.2;font-weight:800;color:#111827">${esc(heading)}</h1>
    <p style="${F};margin:0 0 6px;font-size:15px;color:#111827">Hi ${esc(name)},</p>
    <p style="${F};margin:0;font-size:15px;line-height:1.55;color:#374151">${esc(intro)}</p>
  </td></tr>
  <tr><td align="center" style="padding:22px 24px 6px">
    <a href="${esc(link)}" style="display:inline-block;${F};font-size:15px;font-weight:600;text-decoration:none;padding:13px 26px;border-radius:10px;background:${accent};color:#ffffff">${esc(button)}</a>
  </td></tr>
  <tr><td style="padding:14px 24px 26px"><p style="${F};margin:0;font-size:12px;line-height:1.5;color:#6b7280;text-align:center">${esc(note)}</p></td></tr>
</table></td></tr></table></body></html>`
  return { subject, text, html }
}

/** The emailed invite. */
export function buildStaffInviteEmail({ salon, inviterName, name, role, link, days = INVITE_DAYS }) {
  return linkEmail({
    salon, subject: `You're invited to ${salon.name}`, heading: "You're invited", name, button: 'Set up my login', link,
    intro: `${inviterName || 'The owner'} invited you to log in to ${salon.name}'s staff app as ${ROLE_LABEL[role] ?? role}.`,
    note: `This link works once and expires in ${days} days. If you weren't expecting this, you can ignore this email: nothing happens unless you open the link and choose a password.`,
  })
}

/** The emailed password reset link (sent only when the owner presses "Send reset link"). */
export function buildStaffResetEmail({ salon, ownerName, name, link, minutes = RESET_MINUTES }) {
  return linkEmail({
    salon, subject: `Reset your ${salon.name} password`, heading: 'Reset your password', name, button: 'Choose a new password', link,
    intro: `${ownerName || 'The owner'} sent you this link so you can choose a new password for ${salon.name}'s staff app.`,
    note: `This link works once and expires in ${minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`}. If you didn't ask for this, you can ignore the email: your password stays the same until you use the link.`,
  })
}

async function authEmails(admin) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(`users: ${error.message}`)
  return new Set((data?.users ?? []).map(u => String(u.email ?? '').toLowerCase()))
}

/** Same as api/users.js: a tech profile belongs to one login; keep both link columns in step. */
async function linkTech(admin, userId, techId) {
  await admin.from('nail_techs').update({ user_id: null }).eq('user_id', userId)
  if (techId) {
    await admin.from('user_profiles').update({ tech_id: null }).eq('tech_id', techId).neq('id', userId)
    await admin.from('nail_techs').update({ user_id: userId }).eq('id', techId)
  }
  const { error } = await admin.from('user_profiles').update({ tech_id: techId || null }).eq('id', userId)
  return error
}

const pending = r => !r.accepted_at && !r.revoked_at
const inviteOut = r => ({ id: r.id, name: r.name, email: r.email, role: r.role, techId: r.tech_id, invitedBy: r.invited_by_name, createdAt: r.created_at, expiresAt: r.expires_at, expired: Date.parse(r.expires_at) < Date.now() })

function checkReady() {
  if (!emailConfigured()) throw new HttpError(400, 'Email sending isn\'t set up for this salon yet (ask IT to add the Resend settings). You can still create the login with a password.')
}

/** Make a fresh token for an invite row and email it. On send failure the row is left unchanged. */
async function sendInvite(admin, req, owner, row) {
  checkReady()
  const salon = await loadSalon(admin)
  const base = siteBaseUrl(req)
  if (!base) throw new HttpError(500, 'Could not work out this site\'s web address.')
  const token = newSessionToken()
  const expires = new Date(Date.now() + INVITE_DAYS * 86400000).toISOString()
  const email = buildStaffInviteEmail({ salon, inviterName: owner.name, name: row.name, role: row.role, link: `${base}/join?t=${token}` })
  const sent = await sendEmailBatch({ fromName: salon.name, emails: [{ to: row.email, ...email, replyTo: owner.email || undefined }] })
  if (!sent.ok) throw new HttpError(502, 'The invite email could not be sent. Check the address and try again.')
  const { error } = await admin.from('staff_invites').update({ token_hash: hashToken(token), expires_at: expires }).eq('id', row.id)
  if (error) throw new Error(`invite update: ${error.message}`)
}

const ownerActions = {
  async status() {
    return { configured: emailConfigured(), days: INVITE_DAYS }
  },

  async list(admin) {
    const { data, error } = await admin.from('staff_invites').select('*').is('accepted_at', null).is('revoked_at', null).order('created_at', { ascending: false })
    if (error) throw new Error(`list: ${error.message}`)
    return { invites: (data ?? []).filter(pending).map(inviteOut) }
  },

  async create(admin, body, req, owner) {
    checkReady()
    const email = String(body.email ?? '').trim().toLowerCase()
    const name = String(body.name ?? '').trim().slice(0, 100)
    const role = body.role
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address.')
    if (!name) throw new HttpError(400, 'Enter the person\'s name.')
    if (!ROLES.includes(role)) throw new HttpError(400, 'Choose a role.')
    if ((await authEmails(admin)).has(email)) throw new HttpError(409, 'That email already has a login.')
    // Inserted with a throwaway hash; sendInvite swaps in the real one once the email is out
    const { data: row, error } = await admin.from('staff_invites').insert({
      token_hash: hashToken(newSessionToken()), email, name, role, tech_id: body.techId || null,
      invited_by: owner.id, invited_by_name: owner.name, expires_at: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString(),
    }).select('*').single()
    if (error) throw new Error(`invite insert: ${error.message}`)
    try {
      await sendInvite(admin, req, owner, row)
    } catch (err) {
      await admin.from('staff_invites').delete().eq('id', row.id)
      throw err
    }
    // Only one live invite per address
    await admin.from('staff_invites').update({ revoked_at: new Date().toISOString() })
      .eq('email', email).is('accepted_at', null).is('revoked_at', null).neq('id', row.id)
    return { invite: inviteOut(row) }
  },

  async resend(admin, body, req, owner) {
    const { data: row } = await admin.from('staff_invites').select('*').eq('id', String(body.id ?? '')).maybeSingle()
    if (!row || !pending(row)) throw new HttpError(404, 'That invite is no longer pending.')
    if ((await authEmails(admin)).has(row.email.toLowerCase())) throw new HttpError(409, 'That email already has a login.')
    await sendInvite(admin, req, owner, row)
    const { data: fresh } = await admin.from('staff_invites').select('*').eq('id', row.id).single()
    return { invite: inviteOut(fresh) }
  },

  /** Email a one-time "choose a new password" link to the address the login already has. */
  async 'send-reset'(admin, body, req, owner) {
    checkReady()
    const userId = String(body.userId ?? '')
    if (userId === owner.id) throw new HttpError(400, 'Use "Change password" for your own login.')
    const { data: { user } = {}, error: uErr } = await admin.auth.admin.getUserById(userId)
    if (uErr || !user?.email) throw new HttpError(404, 'That login has no email address. Set a password yourself instead.')
    const { data: profile } = await admin.from('user_profiles').select('name').eq('id', userId).maybeSingle()
    if (!profile) throw new HttpError(404, 'Login not found.')
    const since = new Date(Date.now() - 3600000).toISOString()
    const { count } = await admin.from('staff_reset_links').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since)
    if ((count ?? 0) >= RESET_PER_HOUR) throw new HttpError(429, 'A few reset links were already sent to this person in the last hour. Please wait, or set a password yourself.')

    const salon = await loadSalon(admin)
    const base = siteBaseUrl(req)
    if (!base) throw new HttpError(500, 'Could not work out this site\'s web address.')
    const token = newSessionToken()
    const { data: row, error } = await admin.from('staff_reset_links').insert({
      token_hash: hashToken(token), user_id: userId, email: user.email, created_by: owner.id, created_by_name: owner.name,
      expires_at: new Date(Date.now() + RESET_MINUTES * 60000).toISOString(),
    }).select('id').single()
    if (error) throw new Error(`reset insert: ${error.message}`)
    const email = buildStaffResetEmail({ salon, ownerName: owner.name, name: profile.name || 'there', link: `${base}/reset?t=${token}` })
    const sent = await sendEmailBatch({ fromName: salon.name, emails: [{ to: user.email, ...email, replyTo: owner.email || undefined }] })
    if (!sent.ok) {
      await admin.from('staff_reset_links').delete().eq('id', row.id)
      throw new HttpError(502, 'The email could not be sent. Please try again, or set a password yourself.')
    }
    // Only the newest link works
    await admin.from('staff_reset_links').update({ revoked_at: new Date().toISOString() })
      .eq('user_id', userId).is('used_at', null).is('revoked_at', null).neq('id', row.id)
    return { ok: true, email: user.email }
  },

  async revoke(admin, body) {
    const { error } = await admin.from('staff_invites').update({ revoked_at: new Date().toISOString() })
      .eq('id', String(body.id ?? '')).is('accepted_at', null).is('revoked_at', null)
    if (error) throw new Error(`revoke: ${error.message}`)
    return { ok: true }
  },
}

/** The invite for a link token (still usable), or null. */
async function loadInvite(admin, token) {
  if (!validSessionToken(token)) return null
  const { data: inv } = await admin.from('staff_invites').select('*').eq('token_hash', hashToken(token)).maybeSingle()
  if (!inv || !pending(inv) || Date.parse(inv.expires_at) < Date.now()) return null
  return inv
}

/** A still-usable reset link for a token, or null. */
async function loadReset(admin, token) {
  if (!validSessionToken(token)) return null
  const { data: link } = await admin.from('staff_reset_links').select('*').eq('token_hash', hashToken(token)).maybeSingle()
  if (!link || link.used_at || link.revoked_at || Date.parse(link.expires_at) < Date.now()) return null
  return link
}

const publicActions = {
  async info(admin, body, req) {
    const key = `staffjoin:${clientIp(req)}`
    if (await overLimit(admin, key)) throw new HttpError(429, 'Too many attempts. Please try again later.')
    const salon = await loadSalon(admin)
    const inv = await loadInvite(admin, body.token)
    if (!inv) { await recordHit(admin, key); return { valid: false, salonName: salon.name } }
    return { valid: true, salonName: salon.name, name: inv.name, email: inv.email, role: inv.role, minLength: Math.max(PASSWORD_MIN, 8) }
  },

  async 'reset-info'(admin, body, req) {
    const key = `staffjoin:${clientIp(req)}`
    if (await overLimit(admin, key)) throw new HttpError(429, 'Too many attempts. Please try again later.')
    const salon = await loadSalon(admin)
    const link = await loadReset(admin, body.token)
    if (!link) { await recordHit(admin, key); return { valid: false, salonName: salon.name } }
    const { data: profile } = await admin.from('user_profiles').select('name').eq('id', link.user_id).maybeSingle()
    return { valid: true, salonName: salon.name, name: profile?.name || '', email: link.email, minLength: Math.max(PASSWORD_MIN, 8) }
  },

  async 'reset-accept'(admin, body, req) {
    const key = `staffjoin:${clientIp(req)}`
    if (await overLimit(admin, key)) throw new HttpError(429, 'Too many attempts. Please try again later.')
    await recordHit(admin, key)
    const link = await loadReset(admin, body.token)
    if (!link) throw new HttpError(410, 'This link has expired or was already used. Ask the owner to send a new one.')
    const password = String(body.password ?? '')
    if (password.length < Math.max(PASSWORD_MIN, 8)) throw new HttpError(400, `Please use at least ${Math.max(PASSWORD_MIN, 8)} characters.`)
    if (password.length > 200) throw new HttpError(400, 'That password is too long.')
    const { data: profile } = await admin.from('user_profiles').select('name').eq('id', link.user_id).maybeSingle()
    const weak = weakPasswordReason(password, { email: link.email, name: profile?.name })
    if (weak) throw new HttpError(400, weak)
    // Claim first so a second click can't reuse the link
    const { data: claimed } = await admin.from('staff_reset_links').update({ used_at: new Date().toISOString() })
      .eq('id', link.id).is('used_at', null).is('revoked_at', null).select('id')
    if (!claimed?.length) throw new HttpError(410, 'This link was already used.')
    const { error } = await admin.auth.admin.updateUserById(link.user_id, { password })
    if (error) {
      await admin.from('staff_reset_links').update({ used_at: null }).eq('id', link.id)
      throw new HttpError(400, error.message)
    }
    await admin.from('staff_reset_links').update({ revoked_at: new Date().toISOString() }).eq('user_id', link.user_id).is('used_at', null).is('revoked_at', null)
    return { ok: true, email: link.email }
  },

  async accept(admin, body, req) {
    const key = `staffjoin:${clientIp(req)}`
    if (await overLimit(admin, key)) throw new HttpError(429, 'Too many attempts. Please try again later.')
    await recordHit(admin, key)
    const inv = await loadInvite(admin, body.token)
    if (!inv) throw new HttpError(410, 'This link has expired or was already used. Ask the owner to send a new invite.')
    const password = String(body.password ?? '')
    if (password.length < Math.max(PASSWORD_MIN, 8)) throw new HttpError(400, `Please use at least ${Math.max(PASSWORD_MIN, 8)} characters.`)
    if (password.length > 200) throw new HttpError(400, 'That password is too long.')
    const weak = weakPasswordReason(password, { email: inv.email, name: inv.name })
    if (weak) throw new HttpError(400, weak)

    // Claim the invite first so two clicks can't make two logins
    const { data: claimed } = await admin.from('staff_invites').update({ accepted_at: new Date().toISOString() })
      .eq('id', inv.id).is('accepted_at', null).is('revoked_at', null).select('id')
    if (!claimed?.length) throw new HttpError(410, 'This link was already used.')
    const unclaim = () => admin.from('staff_invites').update({ accepted_at: null }).eq('id', inv.id)

    const { data, error: createErr } = await admin.auth.admin.createUser({ email: inv.email, password, email_confirm: true })
    if (createErr) {
      await unclaim()
      if (/already|registered|exists/i.test(createErr.message)) throw new HttpError(409, 'That email already has a login. Try logging in instead.')
      throw new HttpError(400, createErr.message)
    }
    const userId = data.user.id
    const { error: profErr } = await admin.from('user_profiles').insert({ id: userId, role: inv.role, name: inv.name })
    if (profErr) {
      await admin.auth.admin.deleteUser(userId)
      await unclaim()
      throw new Error(`profile insert: ${profErr.message}`)
    }
    if (inv.tech_id) await linkTech(admin, userId, inv.tech_id)
    await admin.from('activity_log').insert({
      actor_id: inv.invited_by, actor_name: inv.invited_by_name, actor_kind: 'staff', entity: 'user', entity_id: userId,
      action: 'login_created', to_value: inv.role, customer_name: inv.name, detail: `${inv.email} (email invite accepted)`,
      flagged: inv.role === 'owner', flag_reason: inv.role === 'owner' ? 'New owner — full access to everything' : null,
    }).then(() => {}, () => {})
    return { ok: true, email: inv.email }
  },
}

export function createStaffInviteHandler(getAdmin) {
  return async function staffInviteHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    let body = req.body ?? {}
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }
    const admin = getAdmin()
    try {
      if (publicActions[body.action]) return res.status(200).json(await publicActions[body.action](admin, body, req))
      const fn = ownerActions[body.action]
      if (!fn) return res.status(400).json({ error: 'Unknown action.' })
      const owner = await verifyOwner(req, admin)
      if (!owner) return res.status(403).json({ error: 'Only the owner can invite staff.' })
      return res.status(200).json(await fn(admin, body, req, owner))
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
      console.error('[staff-invite]', body.action, err)
      return res.status(500).json({ error: 'Something went wrong. Please try again.' })
    }
  }
}
