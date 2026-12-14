import { supabase } from '../../lib/supabase.js'

// Calls the public booking API (api/booking.mjs). Never reads staff data.
// If a staff member is signed in to the staff app in this browser, their token
// is sent so the server can skip the anti-spam limits (front desk / testing).
async function staffToken() {
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token ?? null
  } catch {
    return null
  }
}

export async function bookingApi(action, payload = {}) {
  let res
  const staff = await staffToken()
  try {
    res = await fetch('/api/booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(staff ? { 'X-Staff-Token': staff } : {}) },
      body: JSON.stringify({ action, ...payload }),
    })
  } catch {
    throw Object.assign(new Error('Could not reach the salon. Check your connection and try again.'), { code: 'NETWORK' })
  }
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) {
    throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { code: data.code, status: res.status })
  }
  if (action === 'account-me' && data?.profile) rememberInitials(data.profile)
  return data
}

// ── Remember the customer's details on this device only (never sent anywhere) ──
const CONTACT_KEY = 'book_contact_v1'

export function loadSavedContact() {
  try {
    const c = JSON.parse(localStorage.getItem(CONTACT_KEY) || 'null')
    if (!c || typeof c !== 'object') return null
    return {
      firstName: String(c.firstName ?? ''), lastName: String(c.lastName ?? ''),
      phone: String(c.phone ?? ''), email: String(c.email ?? ''),
    }
  } catch {
    return null
  }
}

export function saveContact({ firstName, lastName, phone, email }) {
  try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ firstName, lastName, phone, email })) } catch { /* private mode etc. */ }
}

export function forgetContact() {
  try { localStorage.removeItem(CONTACT_KEY) } catch { /* ignore */ }
}

// ── Client account session (migration 031) ──
// "Keep me signed in" → localStorage (survives closing the browser);
// otherwise sessionStorage (gone when the tab closes).
const SESSION_KEY = 'book_session_v1'

export function getSession() {
  try { return localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || null } catch { return null }
}

export function saveSession(token, remember = true) {
  try {
    clearSession()
    ;(remember ? localStorage : sessionStorage).setItem(SESSION_KEY, token)
  } catch { /* private mode etc. */ }
  announceSessionChange()
}

// The header ("Log in" / "My Appointments") listens for this, so it updates the moment someone
// signs in, creates an account or signs out, without a page reload.
export const SESSION_EVENT = 'book-session-change'
function announceSessionChange() {
  try { window.dispatchEvent(new Event(SESSION_EVENT)) } catch { /* ignore */ }
}

export function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem('book_fav_techs_v1'); localStorage.removeItem(INITIALS_KEY) } catch { /* ignore */ }
  announceSessionChange()
}

// The signed-in client's initials for the round account button in the header (BookShell),
// kept on this device from the last account-me answer so every booking page can show them at once.
const INITIALS_KEY = 'book_initials_v1'

export function initialsOf(profile) {
  const first = String(profile?.firstName ?? '').trim()
  const last = String(profile?.lastName ?? '').trim()
  const words = first || last ? [first, last] : String(profile?.name ?? '').trim().split(/\s+/)
  return words.filter(Boolean).map(w => [...w][0]).slice(0, 2).join('').toUpperCase()
}

export function loadInitials() {
  try { return localStorage.getItem(INITIALS_KEY) || '' } catch { return '' }
}

function rememberInitials(profile) {
  const v = initialsOf(profile)
  try {
    if (v === loadInitials()) return
    if (v) localStorage.setItem(INITIALS_KEY, v); else localStorage.removeItem(INITIALS_KEY)
  } catch { return }
  announceSessionChange()
}

// Favourite techs of the signed-in client, cached on this device so the
// booking page can list them first without an extra request.
const FAV_KEY = 'book_fav_techs_v1'

export function loadFavouriteTechs() {
  try { const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
}

export function saveFavouriteTechs(ids) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(ids ?? [])) } catch { /* ignore */ }
}
