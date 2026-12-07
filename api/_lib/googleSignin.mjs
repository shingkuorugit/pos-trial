// "Continue with Google" for client accounts (migration 051). Pure helpers: no database, no network.
// The flow runs on the salon's own address (redirect URI = <site>/api/booking), so Google shows that
// domain and never a database URL. Needs GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET in the salon's
// Vercel project AND the owner's switch (app_settings.google_signin = 'true').
import { randomBytes } from 'node:crypto'

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const STATE_COOKIE = 'g_oauth'
export const STATE_TTL_SEC = 600

/** Keys present in the environment? (the owner's switch is checked separately) */
export function googleConfigured(env = process.env) {
  return !!(String(env.GOOGLE_CLIENT_ID ?? '').trim() && String(env.GOOGLE_CLIENT_SECRET ?? '').trim())
}

export function newState() {
  return randomBytes(24).toString('hex')
}

/** Where Google sends people back to: the booking API on the salon's own address. */
export function redirectUri(baseUrl) {
  return `${String(baseUrl).replace(/\/+$/, '')}/api/booking`
}

export function buildAuthUrl({ clientId, baseUrl, state }) {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(baseUrl), response_type: 'code',
    scope: 'openid email profile', state, prompt: 'select_account',
  })
  return `${GOOGLE_AUTH_URL}?${q}`
}

/** The cookie that ties the sign-in to the browser that started it. Value = `<state>.<1|0 remember>`. */
export function stateCookie(state, remember, { secure = true } = {}) {
  return `${STATE_COOKIE}=${state}.${remember ? 1 : 0}; Max-Age=${STATE_TTL_SEC}; Path=/api/booking; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}
export function clearStateCookie({ secure = true } = {}) {
  return `${STATE_COOKIE}=; Max-Age=0; Path=/api/booking; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

// Extra context that must survive the trip to Google: which booking to attach the new account to
// (token + booking ID, same proof as creating a password account) and whether to resume a booking.
export const CTX_COOKIE = 'g_ctx'
const TOKEN_RE = /^[\w-]{10,100}$/
const CODE_RE = /^[A-Z0-9]{6,10}$/

/** Cleans what the browser asked for: { link: { token, code } | null, back: 'book' | null }. */
export function cleanCtx({ token, code, back } = {}) {
  const t = String(token ?? ''), c = String(code ?? '').toUpperCase()
  return { link: TOKEN_RE.test(t) && CODE_RE.test(c) ? { token: t, code: c } : null, back: back === 'book' ? 'book' : null }
}
export function ctxCookie(ctx, { secure = true } = {}) {
  const v = Buffer.from(JSON.stringify(ctx)).toString('base64url')
  return `${CTX_COOKIE}=${v}; Max-Age=${STATE_TTL_SEC}; Path=/api/booking; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}
export function clearCtxCookie({ secure = true } = {}) {
  return `${CTX_COOKIE}=; Max-Age=0; Path=/api/booking; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}
export function readCtxCookie(header) {
  const m = String(header ?? '').split(/;\s*/).map(p => p.split('=')).find(([k]) => k === CTX_COOKIE)
  try {
    const o = JSON.parse(Buffer.from(m?.slice(1).join('=') ?? '', 'base64url').toString('utf8'))
    return cleanCtx({ token: o?.link?.token, code: o?.link?.code, back: o?.back })
  } catch {
    return cleanCtx({})
  }
}

/** { state, remember } from the Cookie header, or null. */
export function readStateCookie(header) {
  const m = String(header ?? '').split(/;\s*/).map(p => p.split('=')).find(([k]) => k === STATE_COOKIE)
  const v = m?.slice(1).join('=') ?? ''
  const mm = /^([a-f0-9]{48})\.([01])$/.exec(v)
  return mm ? { state: mm[1], remember: mm[2] === '1' } : null
}

/**
 * Claims from the id_token Google returned for our own code exchange (received straight from Google
 * over TLS, so no signature check is needed — we do check who it is for and that the email is verified).
 * Returns { sub, email, name } or null.
 */
export function readIdToken(idToken, clientId) {
  try {
    const part = String(idToken ?? '').split('.')[1]
    if (!part) return null
    const c = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    if (c.aud !== clientId) return null
    if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return null
    if (c.exp && c.exp * 1000 < Date.now()) return null
    const email = String(c.email ?? '').trim().toLowerCase()
    if (!c.sub || !email || c.email_verified !== true) return null
    return { sub: String(c.sub), email, name: String(c.name ?? '').trim().slice(0, 100) }
  } catch {
    return null
  }
}

/** The page the browser lands on: the session rides in the #fragment, which never reaches a server or log. */
export function landingUrl(baseUrl, { session, remember, back = null }) {
  return `${String(baseUrl).replace(/\/+$/, '')}/book/google#s=${session}&r=${remember ? 1 : 0}${back === 'book' ? '&b=book' : ''}`
}
export function failUrl(baseUrl, reason) {
  return `${String(baseUrl).replace(/\/+$/, '')}/book/account?google=${encodeURIComponent(reason)}`
}
