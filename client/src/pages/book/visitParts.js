import { salonToUtc, daysBetween } from '../../utils/schedule.mjs'
import { torontoToday } from '../../utils/calculations.js'
import { buildIcs } from '../../utils/icsFile.mjs'

// Helpers for the brand-colour visit card (VisitCard.jsx), shared by My Appointments
// and the booking page's confirmation.

/** White tile buttons that sit on the card (Add to calendar, Directions, …). */
export const HERO_BTN = 'flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-white px-2 py-3 text-sm font-semibold text-pink-800 hover:bg-pink-50 text-center leading-tight'

/** One row per guest: their services joined with "+", and who is doing them. */
export function visitRows(booking) {
  return (booking.guests ?? []).map(g => {
    const techs = [...new Set(g.services.map(x => x.tech).filter(Boolean))]
    return { key: g.index, guest: booking.guests.length > 1 ? g.name : null, title: g.services.map(x => x.name).join(' + '), techs }
  })
}

/** "Add to calendar": downloads a one-event .ics file (Apple, Google, Outlook). */
export function downloadIcs(booking, salon) {
  const rows = visitRows(booking)
  const what = rows.map(r => r.title).join(', ')
  const who = [...new Set(rows.flatMap(r => r.techs))].filter(x => x !== 'Any professional')
  const text = buildIcs({
    uid: `${booking.code || booking.token}@booking`,
    title: `${what}${who.length ? ` with ${who.join(', ')}` : ''}${salon?.salonName ? ` — ${salon.salonName}` : ''}`,
    start: salonToUtc(booking.date, booking.start),
    end: salonToUtc(booking.date, booking.end),
    location: [salon?.salonName, salon?.address].filter(Boolean).join(', '),
    description: booking.code ? `Booking ID: ${booking.code}` : '',
  })
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `appointment-${booking.date}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// "with Chloe", "with Chloe & Amy", "with any professional"
export function withText(guests) {
  const names = [...new Set(guests.flatMap(g => g.services.map(s => s.tech)))]
  if (!names.length) return ''
  const label = n => (n === 'Any professional' ? 'any professional' : n)
  if (names.length === 1) return `with ${label(names[0])}`
  if (names.length === 2) return `with ${label(names[0])} & ${label(names[1])}`
  return `with ${names.length} professionals`
}

/** "Today", "Tomorrow", "in 3 days" (calendar days from the salon's today); '' for a past date. */
export function countdownText(date, today = torontoToday()) {
  const n = daysBetween(today, date)
  if (n < 0 || Number.isNaN(n)) return ''
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `in ${n} days`
}
