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
