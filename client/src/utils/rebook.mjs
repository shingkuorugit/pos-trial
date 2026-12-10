// "Book again" links for the client's My Appointments page. Pure.
//
// A past visit (its services in order, each with serviceId / techId) is turned
// into booking-page picks: items [{ mainId, addonIds }], using the online menu
// from the booking API's `config` (services with isMain / isAddon / addonIds,
// techs with serviceIds). The link carries them to /book:
//   /book?svc=<main>~<addon>~<addon>,<main>&tech=<id>&date=YYYY-MM-DD&start=<minutes>

/** Past visit lines → items the booking page understands (things no longer online are dropped). */
export function visitToItems(lines, services) {
  const map = new Map((services ?? []).map(s => [s.id, s]))
  const items = []
  for (const line of lines ?? []) {
    const svc = map.get(line.serviceId)
    if (!svc) continue
    const last = items[items.length - 1]
    const offeredByLast = last && (map.get(last.mainId)?.addonIds ?? []).includes(svc.id)
    if (svc.isAddon && offeredByLast) {
      if (!last.addonIds.includes(svc.id)) last.addonIds.push(svc.id)
    } else if (svc.isMain ?? !svc.isAddon) {
      if (!items.some(it => it.mainId === svc.id)) items.push({ mainId: svc.id, addonIds: [] })
    }
  }
  return items
}

/** The one tech who did the whole visit and can still do every main online, else null (= Any). */
export function visitTech(lines, items, techs) {
  const ids = [...new Set((lines ?? []).map(l => l.techId).filter(Boolean))]
  if (ids.length !== 1) return null
  const tech = (techs ?? []).find(t => t.id === ids[0])
  if (!tech) return null
  return items.every(it => tech.serviceIds.includes(it.mainId)) ? tech.id : null
}

/** Link to the booking page with these picks (and optionally a tech and a time). */
export function rebookLink({ items = [], techId = null, date = null, start = null } = {}) {
  const q = new URLSearchParams()
  if (items.length) q.set('svc', items.map(it => [it.mainId, ...it.addonIds].join('~')).join(','))
  if (techId) q.set('tech', techId)
  if (items.length && date && Number.isFinite(start)) { q.set('date', date); q.set('start', String(start)) }
  const s = q.toString()
  return s ? `/book?${s}` : '/book'
}

/** Read a rebook link back, checked against today's online menu. null when there is nothing to use. */
export function parseRebook(search, services, techs) {
  const q = new URLSearchParams(search)
  const map = new Map((services ?? []).map(s => [s.id, s]))
  const items = []
  for (const part of (q.get('svc') ?? '').split(',').filter(Boolean)) {
    const [mainId, ...addons] = part.split('~')
    const main = map.get(mainId)
    if (!main || !(main.isMain ?? !main.isAddon) || items.some(it => it.mainId === mainId)) continue
    items.push({ mainId, addonIds: [...new Set(addons)].filter(id => (main.addonIds ?? []).includes(id)) })
  }
  const tech = (techs ?? []).find(t => t.id === q.get('tech')) ?? null
  // A tech who can't do one of the services is dropped (Any), like the booking page itself does.
  const techId = tech && items.every(it => tech.serviceIds.includes(it.mainId)) ? tech.id : null
  const date = q.get('date')
  const start = Number(q.get('start'))
  const slot = items.length && /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && Number.isInteger(start) && start >= 0 && start < 1440
    ? { date, start } : null
  if (!items.length && !tech) return null
  return { items, techId: tech ? (items.length ? techId : tech.id) : null, slot }
}

/** The latest visit that can still be booked again online: { visit, items, techId } or null. */
export function lastRebookable(history, services, techs) {
  for (const visit of history ?? []) {
    const items = visitToItems(visit.services, services)
    if (items.length) return { visit, items, techId: visitTech(visit.services, items, techs) }
  }
  return null
}

/** "3 weeks" / "5 days" / "2 months" between two YYYY-MM-DD dates. */
export function sinceText(fromDate, today) {
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(fromDate)) / 86400000))
  if (days < 14) return days === 1 ? '1 day' : `${days} days`
  if (days < 63) return `${Math.round(days / 7)} weeks`
  const months = Math.round(days / 30)
  return months === 1 ? '1 month' : `${months} months`
}

/** First `n` free start times from an availability response ({ slots: { date: [{ start }] } }). */
export function firstOpenings(slots, n = 3) {
  const out = []
  for (const date of Object.keys(slots ?? {}).sort()) {
    for (const s of slots[date] ?? []) {
      out.push({ date, start: s.start })
      if (out.length >= n) return out
    }
  }
  return out
}
