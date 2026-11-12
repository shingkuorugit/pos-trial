// Builds the availability "day" (shifts, bookings, cleanup, today's commission)
// for staff screens from db.getDayLoad(date). Same rules as the online booking API.
import { buildDay } from './availability.mjs'
import { summarizeDays } from './dayLoad.mjs'

export function buildFairDay({ dayLoad, date, techs, techServices, cleanup = 5, excludeApptId = null }) {
  if (!dayLoad || dayLoad.date !== date) return null
  const pct = new Map(techs.map(x => [x.id, x.commission_pct]))
  const qualified = new Set(techServices.map(r => `${r.tech_id}:${r.service_id}`))
  const { busyByDate, commissionByDate } = summarizeDays({
    items: dayLoad.items, blocks: dayLoad.blocks, slips: dayLoad.slips,
    pctFor: id => pct.get(id), excludeApptId,
  })
  return buildDay({
    techs, qualified, shiftData: dayLoad.shiftData, date, cleanup,
    busy: busyByDate.get(date) ?? new Map(), commission: commissionByDate.get(date) ?? new Map(),
  })
}

/** Quick prices saved on a service (numbers > 0, sorted). */
export function quickPricesOf(service) {
  const list = Array.isArray(service?.quick_prices) ? service.quick_prices : []
  return [...new Set(list.map(Number).filter(n => n > 0))].sort((a, b) => a - b)
}
