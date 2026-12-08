// Builds the availability "day" (shifts, bookings, cleanup, today's commission)
// for staff screens from db.getDayLoad(date). Same rules as the online booking API.
import { buildDay } from './availability.mjs'
import { summarizeDays } from './dayLoad.mjs'
import { checkinMap, rotationOptionsOf } from './waitTime.mjs'
import { salonNowMinutes, salonToUtc } from './schedule.mjs'
import { torontoToday } from './calculations.js'

export function buildFairDay({ dayLoad, date, techs, techServices, cleanup = 5, excludeApptId = null, overrun = 0 }) {
  if (!dayLoad || dayLoad.date !== date) return null
  const pct = new Map(techs.map(x => [x.id, x.commission_pct]))
  const qualified = new Set(techServices.map(r => `${r.tech_id}:${r.service_id}`))
  const durations = dayLoad.durations ?? new Map()
  const rotation = rotationOptionsOf(dayLoad.rotationSettings ?? {})
  const { busyByDate, commissionByDate, turnsByDate } = summarizeDays({
    items: dayLoad.items, blocks: dayLoad.blocks, slips: dayLoad.slips,
    pctFor: id => pct.get(id), durationFor: id => durations.get(id) ?? 30, excludeApptId,
    requestPct: rotation.requestPct,
  })
  // dayLoad.mode: Admin → Nail techs → Staff recommendation (fair share or wait time)
  return buildDay({
    techs, qualified, shiftData: dayLoad.shiftData, date, cleanup, mode: dayLoad.mode,
    busy: busyByDate.get(date) ?? new Map(), commission: commissionByDate.get(date) ?? new Map(),
    turns: turnsByDate.get(date) ?? new Map(),
    // Today page check-ins: when wait time starts, who goes first on a tie, who is here now
    checkins: checkinMap(dayLoad.checkins ?? [], salonToUtc(date, 0).getTime()),
    now: date === torontoToday() ? salonNowMinutes() : null,
    rotation, flex: dayLoad.flexAny === true, overrun,
  })
}

/** Quick prices saved on a service (numbers > 0, sorted). */
export function quickPricesOf(service) {
  const list = Array.isArray(service?.quick_prices) ? service.quick_prices : []
  return [...new Set(list.map(Number).filter(n => n > 0))].sort((a, b) => a - b)
}
