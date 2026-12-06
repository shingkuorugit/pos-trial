// ─────────────────────────────────────────────────────────────────────────────
// Client account helpers for the public booking API (migration 031).
// Passwords: scrypt with a random salt. Sessions: a random token lives on the
// client's device; only its SHA-256 is stored, so a database leak can't be
// used to sign in.
// ─────────────────────────────────────────────────────────────────────────────
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb)
const KEYLEN = 64
const COST = { N: 16384, r: 8, p: 1 }

export const PASSWORD_MIN = 8
export const SESSION_DAYS_REMEMBER = 90
export const SESSION_HOURS_SHORT = 12
const SESSION_RE = /^[a-f0-9]{64}$/

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(String(password).normalize('NFKC'), salt, KEYLEN, COST)
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, N, r, p, saltB64, keyB64] = parts
  const expected = Buffer.from(keyB64, 'base64')
  const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p) })
  return key.length === expected.length && timingSafeEqual(key, expected)
}

/** Same work as a real check, so "no such email" and "wrong password" take equal time. */
let dummyHash = null
export async function burnPasswordCheck(password) {
  dummyHash ??= await hashPassword('not-a-real-password')
  await verifyPassword(password, dummyHash)
}

// ── Weak passwords ──
// The most common passwords from public breach lists (8+ characters, since
// shorter ones are already refused), plus salon words and simple patterns.
const COMMON = new Set(`
password password1 password12 password123 password1234 passw0rd p@ssword p@ssw0rd passwort
12345678 123456789 1234567890 0123456789 87654321 11111111 22222222 00000000 12121212 11223344
123123123 12341234 12344321 qwertyui qwertyuiop qwerty123 qwerty12 1q2w3e4r 1q2w3e4r5t 1qaz2wsx
zaq12wsx asdfghjk asdfasdf asdfghjkl zxcvbnm1 abcd1234 abc12345 abcdefg1 abcdefgh a1b2c3d4
iloveyou iloveyou1 iloveyou2 princess princess1 sunshine sunshine1 football baseball basketball
superman batman123 starwars pokemon1 trustno1 whatever letmein1 welcome1 welcome123 changeme
monkey12 dragon12 master12 shadow12 michael1 jennifer jessica1 ashley12 daniel12 charlie1
loveyou1 lovely12 butterfly flower12 flowers1 rainbow1 chocolate cookie12 summer12 summer2024
summer2025 summer2026 winter2024 winter2025 winter2026 spring2025 spring2026 autumn2025
computer internet samsung1 iphone12 google12 facebook instagram youtube1 linkedin
canada123 toronto1 ontario1 mississauga vancouver montreal
nails123 nail1234 nailsalon nailgallery manicure pedicure beautiful beauty123 pretty12 gelnails
`.trim().split(/\s+/))

/** Reason the password is too easy to guess, or null if it's acceptable. */
export function weakPasswordReason(password, { email = '', name = '' } = {}) {
  const p = String(password).toLowerCase()
  if (COMMON.has(p)) return 'That password is too common. Please choose another.'
  if (/^(.)\1+$/.test(p)) return 'Please don’t use the same character over and over.'
  if (/^\d+$/.test(p) && ('01234567890'.includes(p) || '09876543210'.includes(p))) return 'Please don’t use a simple number sequence.'
  const local = String(email).toLowerCase().split('@')[0]
  if (local.length >= 4 && p.includes(local)) return 'Please don’t use your email in your password.'
  for (const part of String(name).toLowerCase().split(/\s+/)) {
    if (part.length >= 4 && p.replace(/[^a-z]/g, '') === part) return 'Please don’t use just your name as your password.'
  }
  return null
}

/**
 * True when the password appears in a public breach list (Have I Been Pwned "range" API).
 * Only the first 5 characters of the password's SHA-1 are sent, never the password. If the
 * service is slow or down this says false, so it can never block someone from signing up.
 */
export async function isBreachedPassword(password, fetchFn = fetch) {
  try {
    const sha = createHash('sha1').update(String(password)).digest('hex').toUpperCase()
    const res = await fetchFn(`https://api.pwnedpasswords.com/range/${sha.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return false
    const suffix = sha.slice(5)
    for (const line of (await res.text()).split(/\r?\n/)) {
      const [h, n] = line.trim().split(':')
      if (h === suffix && Number(n) > 0) return true
    }
    return false
  } catch { return false }
}

export function newSessionToken() {
  return randomBytes(32).toString('hex')
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

export function validSessionToken(token) {
  return typeof token === 'string' && SESSION_RE.test(token)
}

export function normEmail(e) {
  return String(e ?? '').trim().toLowerCase()
}
