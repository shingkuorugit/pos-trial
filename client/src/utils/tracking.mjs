// ─────────────────────────────────────────────────────────────────────────────
// Booking conversion tracking (Settings → Online booking → Tracking).
// Pure — shared by the booking API (api/_lib/booking.mjs) and the booking pages.
//
// A salon can paste a Google Tag Manager container ID (app_settings.gtm_id).
// GTM then loads on the public booking pages only (never the staff app), and
// a `booking_complete` event is pushed once the server confirms a booking.
// The event never carries personal info (no name, email, phone or notes).
// ─────────────────────────────────────────────────────────────────────────────

/** 'gtm-abc123' / ' GTM-ABC123 ' → 'GTM-ABC123', or '' if it isn't a GTM container ID. */
export function normalizeGtmId(value) {
  const v = String(value ?? '').trim().toUpperCase()
  return /^GTM-[A-Z0-9]{4,12}$/.test(v) ? v : ''
}

/**
 * The dataLayer event for a confirmed booking, from the booking API's summary.
 * value = services before tax; custom-price ("TBD") services count as 0.
 */
export function bookingCompleteEvent(summary, currency = 'CAD') {
  const names = []
  for (const g of summary?.guests ?? []) {
    for (const s of g.services ?? []) if (s.name && !names.includes(s.name)) names.push(s.name)
  }
  const value = Math.round((Number(summary?.subtotal) || 0) * 100) / 100
  return {
    event: 'booking_complete',
    booking_id: String(summary?.code ?? ''),
    service: names.join(', '),
    value,
    currency: /^[A-Z]{3}$/.test(String(currency)) ? String(currency) : 'CAD',
  }
}
