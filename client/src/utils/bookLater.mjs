// "Book a time" at the checkout — pure helpers. A customer phones and will come in later:
// find the times when every tech in the cart is free, using the same engine as online booking.
import { findStartTimes } from './availability.mjs'
import { addDays } from './schedule.mjs'

/** Today and the next days, as YYYY-MM-DD. */
export const dateOptions = (today, n = 7) => Array.from({ length: n }, (_, i) => addDays(today, i))

/** "Today", "Tomorrow", or "Fri, Dec 5". */
export function dayLabel(date, { today, locale = 'en-CA', todayWord = 'Today', tomorrowWord = 'Tomorrow' }) {
  if (date === today) return todayWord
  if (date === addDays(today, 1)) return tomorrowWord
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/**
 * The cart as "guests" for the availability engine: each tech's lines run back to back,
 * and different techs start together — the same shape Start service uses (planStart).
 */
export function guestsFromCart({ cart, services }) {
  const byTech = new Map()
  for (const l of cart.lines) {
    const svc = services.find(s => s.id === l.serviceId)
    const lines = byTech.get(l.techId) ?? []
    lines.push({
      serviceId: l.serviceId, techId: l.techId, price: Number(l.price) || 0,
      duration: Math.max(5, Number(svc?.duration_min) || 30), isAddon: Boolean(l.parentId),
    })
    byTech.set(l.techId, lines)
  }
  return [...byTech.values()].map(lines => ({ lines }))
}

/** tech_services rows, plus "can do everything" rows for techs nobody has ticked services for
 * (the walk-in checkout lets those techs do every service). */
export function qualifiedRows(techs, techServices, services) {
  const has = new Set(techServices.map(r => r.tech_id))
  const extra = techs.filter(x => !has.has(x.id)).flatMap(x => services.map(s => ({ tech_id: x.id, service_id: s.id })))
  return [...techServices, ...extra]
}

/** Start times (minutes after midnight) when the whole cart fits. */
export function slotStarts({ day, guests, earliest = 0, interval = 15 }) {
  if (!day || guests.length === 0) return []
  return findStartTimes(day, guests, { interval, earliest, maxStay: 0 }).map(x => x.start)
}
