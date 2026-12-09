// Reports → Service times (pure). One row per checked-out visit whose start was really marked ("Start" button):
//   wait   = arrived -> started   (only when "Arrived" was pressed too)
//   delay  = scheduled start -> started   (> 0 = the customer was started late)
//   length = started -> ended (Finish button, otherwise checkout) vs the booked length (scheduled start -> booked end)
// These help the owner see whether customers wait too long or visits run over, i.e. problems with onboarding and
// the customer experience. Minutes, rounded to 0.1.
const min = (a, b) => Math.round(((Date.parse(b) - Date.parse(a)) / 60000) * 10) / 10

/** appts: rows from db.getVisitTimes. Returns [{ id, name, techIds, hour, scheduled, wait, delay, length, booked, over }]. */
export function visitRows(appts, utcToSalon) {
  const out = []
  for (const a of appts ?? []) {
    if (!a.service_started_at || a.service_start_marked !== true) continue
    const items = (a.items ?? []).filter(i => i.active !== false && i.start_at)
    if (!items.length) continue
    const scheduled = items.map(i => i.start_at).sort()[0]
    const bookedEnd = items.map(i => i.planned_end_at ?? i.end_at).sort().slice(-1)[0]
    const wait = a.arrived_at ? Math.max(0, min(a.arrived_at, a.service_started_at)) : null
    const delay = min(scheduled, a.service_started_at) // negative = started early
    const length = a.service_ended_at && Date.parse(a.service_ended_at) > Date.parse(a.service_started_at) ? min(a.service_started_at, a.service_ended_at) : null
    const booked = min(scheduled, bookedEnd)
    out.push({
      id: a.id, name: a.customer_name || '', techIds: [...new Set(items.map(i => i.tech_id))], scheduled,
      hour: utcToSalon ? Math.floor(utcToSalon(new Date(scheduled)).minutes / 60) : null,
      wait, delay, length, booked, over: length != null && booked > 0 ? Math.round((length - booked) * 10) / 10 : null,
    })
  }
  return out
}

const avg = xs => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null)
const nums = xs => xs.filter(x => x != null)

function stats(rows) {
  const waits = nums(rows.map(r => r.wait)), delays = rows.map(r => r.delay).filter(d => d != null), overs = nums(rows.map(r => r.over))
  return {
    visits: rows.length,
    avgWait: avg(waits), maxWait: waits.length ? Math.max(...waits) : null, waitCount: waits.length,
    avgDelay: avg(delays.map(d => Math.max(0, d))), lateCount: delays.filter(d => d > 5).length,   // started more than 5 min after the scheduled time
    avgOver: avg(overs), overCount: overs.filter(o => o > 5).length, lengthCount: overs.length,    // ran more than 5 min over the booked length
  }
}

/** { all, byTech: [{ id, name, ...stats }], byHour: [{ hour, ...stats }] }. A visit counts for every tech on it. */
export function summarizeVisits(rows, techs = []) {
  const techIds = [...new Set(rows.flatMap(r => r.techIds))]
  const byTech = techIds.map(id => ({ id, name: techs.find(t => t.id === id)?.name ?? '—', ...stats(rows.filter(r => r.techIds.includes(id))) }))
    .sort((a, b) => b.visits - a.visits)
  const hours = [...new Set(rows.map(r => r.hour).filter(h => h != null))].sort((a, b) => a - b)
  const byHour = hours.map(h => ({ hour: h, ...stats(rows.filter(r => r.hour === h)) }))
  return { all: stats(rows), byTech, byHour }
}
