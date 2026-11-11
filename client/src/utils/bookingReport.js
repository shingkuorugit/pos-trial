// Booking report numbers — pure, no database access.
import { utcToSalon, isoWeekday } from './schedule.mjs'

const firstItem = a => a.items.reduce((m, it) => (!m || it.start_at < m.start_at ? it : m), null)
const value = items => items.reduce((s, it) => s + (parseFloat(it.price) || 0), 0)

/**
 * appts: appointments with items (all statuses, including cancelled).
 * Only appointments whose first service starts within [fromDate, toDate] count.
 */
export function computeBookingReport(appts, techs, fromDate, toDate) {
  const techName = id => techs.find(t => t.id === id)?.name ?? 'Former team member'

  const list = appts
    .filter(a => a.items?.length)
    .map(a => {
      const first = firstItem(a)
      const start = utcToSalon(first.start_at)
      return { ...a, _first: first, _date: start.date, _minutes: start.minutes }
    })
    .filter(a => a._date >= fromDate && a._date <= toDate)

  const active = list.filter(a => a.status !== 'cancelled')
  const count = s => list.filter(a => a.status === s).length

  const completed = count('completed')
  const noShow = count('no_show')
  const cancelled = count('cancelled')

  const priced = active.map(a => value(a.items)).filter(v => v > 0)
  const online = active.filter(a => a.source === 'online')
  const leadDays = online.map(a => (Date.parse(a._first.start_at) - Date.parse(a.created_at)) / 86400000).filter(d => d >= 0)

  // Busiest days (Mon–Sun) and start hours — not counting cancellations
  const byWeekday = Array(7).fill(0)
  const byHour = Array(24).fill(0)
  active.forEach(a => {
    byWeekday[isoWeekday(a._date) - 1]++
    byHour[Math.floor(a._minutes / 60)]++
  })

  // Per tech / per service — counted per service performed
  const techMap = new Map()
  const svcMap = new Map()
  for (const a of active) {
    for (const it of a.items) {
      if (!techMap.has(it.tech_id)) {
        techMap.set(it.tech_id, { id: it.tech_id, name: techName(it.tech_id), services: 0, completed: 0, noShow: 0, requested: 0, online: 0, value: 0 })
      }
      const t = techMap.get(it.tech_id)
      t.services++
      if (a.status === 'completed') t.completed++
      if (a.status === 'no_show') t.noShow++
      if (it.tech_requested) t.requested++
      if (a.source === 'online') t.online++
      t.value += parseFloat(it.price) || 0

      const key = it.service_name
      if (!svcMap.has(key)) svcMap.set(key, { name: key, count: 0, online: 0, value: 0 })
      const s = svcMap.get(key)
      s.count++
      if (a.source === 'online') s.online++
      s.value += parseFloat(it.price) || 0
    }
  }

  return {
    total: list.length,
    active: active.length,
    bySource: {
      online: list.filter(a => a.source === 'online').length,
      staff: list.filter(a => a.source === 'staff').length,
      walk_in: list.filter(a => a.source === 'walk_in').length,
    },
    completed,
    noShow,
    cancelled,
    cancelledByClient: list.filter(a => a.status === 'cancelled' && a.cancelled_by_customer).length,
    pending: count('pending'),
    upcoming: active.filter(a => ['pending', 'booked', 'arrived', 'started'].includes(a.status)).length,
    noShowRate: completed + noShow > 0 ? noShow / (completed + noShow) : null,
    cancelRate: list.length > 0 ? cancelled / list.length : null,
    avgValue: priced.length ? priced.reduce((s, v) => s + v, 0) / priced.length : null,
    bookedValue: active.reduce((s, a) => s + value(a.items), 0),
    avgLeadDays: leadDays.length ? leadDays.reduce((s, d) => s + d, 0) / leadDays.length : null,
    byWeekday,
    byHour,
    techs: [...techMap.values()].sort((a, b) => b.services - a.services),
    services: [...svcMap.values()].sort((a, b) => b.count - a.count),
  }
}
