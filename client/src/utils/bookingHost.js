// Is the app being opened on a customer-facing booking address?
// e.g. book.nailgallery859.ca — any host starting with "book.", plus any listed
// in the VITE_BOOKING_HOSTS env var (comma-separated) for salons that use a
// different name. On a booking host, signed-out visitors to the staff app are
// sent to /book instead of the staff login; staff sign in at /login.
export function isBookingHost(hostname = typeof window !== 'undefined' ? window.location.hostname : '') {
  const h = String(hostname).toLowerCase()
  const extra = String(import.meta.env.VITE_BOOKING_HOSTS ?? '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  return h.startsWith('book.') || extra.includes(h)
}
