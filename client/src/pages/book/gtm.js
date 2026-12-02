// Google Tag Manager for the public booking pages (browser only).
// Loaded only by BookShell, and only when the salon set a container ID.
// The staff app reloads itself if it ever finds GTM loaded (Layout.jsx), so
// GTM never runs alongside staff pages.
import { normalizeGtmId, bookingCompleteEvent } from '../../utils/tracking.mjs'

/** Load the GTM container once per page load (the official snippet, as code). */
export function loadGtm(rawId) {
  const id = normalizeGtmId(rawId)
  if (!id || window.__bookGtm) return
  window.__bookGtm = id
  window.dataLayer = window.dataLayer || []
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`
  document.head.prepend(s)
}

/**
 * Tell GTM a booking was saved. Call ONLY after the server confirmed it.
 * Sent once per booking ID, even if the confirmation re-renders or reloads.
 */
export function pushBookingComplete(summary, currency) {
  if (!window.__bookGtm) return // tracking not set up for this salon
  const ev = bookingCompleteEvent(summary, currency)
  if (!ev.booking_id) return
  const key = `booked_${ev.booking_id}`
  try { if (sessionStorage.getItem(key)) return } catch { /* private mode */ }
  window.dataLayer = window.dataLayer || []
  window.dataLayer.push(ev)
  try { sessionStorage.setItem(key, '1') } catch { /* ignore */ }
}
