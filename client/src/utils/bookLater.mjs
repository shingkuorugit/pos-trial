// "Book a time" at the checkout — pure helpers. A customer phones and will come in later:
// find the times when every tech in the cart is free, using the same engine as online booking.
import { findStartTimes, assignAt } from './availability.mjs'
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
export function guestsFromCart({ cart, services, any = false }) {
  const byTech = new Map()
  for (const l of cart.lines) {
    const svc = services.find(s => s.id === l.serviceId)
    const lines = byTech.get(l.techId) ?? []
    lines.push({
      // any: "Any professional" — the engine picks the techs (the cart's techs only decide how the services are grouped)
      serviceId: l.serviceId, techId: any ? null : l.techId, price: Number(l.price) || 0,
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

/**
 * "Any professional" booking at `start`: let the engine (utils/availability.mjs, packing first) choose the techs.
 * Returns a plan like planStart() ([{ lineId, techId, serviceId, serviceName, price, startMin, endMin }]) with the
 * chosen techs and times, or null when it no longer fits. Add-ons keep the tech of the service before them.
 */
/** Staff booking a future visit may run a service this many minutes past a tech's shift (online booking never can). */
export const STAFF_OVERRUN_MIN = 90

export function assignAny({ day, cart, services, start, interval = 15 }) {
  const guests = guestsFromCart({ cart, services, any: true })
  const assignment = assignAt(day, guests, start, { step: interval })
  if (!assignment) return null
  const order = []                       // original tech → guest index, in the same order guestsFromCart used
  const seen = new Map()
  return cart.lines.map(l => {
    if (!order.includes(l.techId)) order.push(l.techId)
    const gi = order.indexOf(l.techId)
    const li = seen.get(gi) ?? 0
    seen.set(gi, li + 1)
    const a = assignment.find(x => x.gi === gi && x.li === li)
    const svc = services.find(x => x.id === l.serviceId)
    return { lineId: l.id, techId: a.techId, serviceId: l.serviceId, serviceName: svc?.name ?? '', price: Number(l.price) || 0, startMin: a.start, endMin: a.end }
  })
}
