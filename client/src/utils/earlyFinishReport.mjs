// Reports → Early finishes (pure). Rows are early_finishes records (migration 059): services that ended before
// their booked time, either by "Tech finished" (source 'button') or because checkout happened early ('checkout').
// `completed` = Map techId → services completed in the same period (from the booking report), for the share column.

/** → { total, minutes, avg, byTech: [{ id, name, count, button, checkout, minutes, avg, max, share }] } (most early finishes first) */
export function summarizeEarly(rows, techs = [], completed = new Map()) {
  const nameOf = id => techs.find(t => t.id === id)?.name ?? '—'
  const by = new Map()
  for (const r of rows ?? []) {
    const e = by.get(r.tech_id) ?? { id: r.tech_id, name: nameOf(r.tech_id), count: 0, button: 0, checkout: 0, minutes: 0, max: 0 }
    e.count++
    if (r.source === 'checkout') e.checkout++; else e.button++
    e.minutes += Number(r.minutes_early) || 0
    e.max = Math.max(e.max, Number(r.minutes_early) || 0)
    by.set(r.tech_id, e)
  }
  const byTech = [...by.values()].map(e => {
    const done = completed.get?.(e.id)
    return { ...e, avg: e.count ? e.minutes / e.count : 0, share: done > 0 ? e.count / done : null }
  }).sort((a, b) => b.count - a.count || b.minutes - a.minutes)
  const total = byTech.reduce((s, e) => s + e.count, 0)
  const minutes = byTech.reduce((s, e) => s + e.minutes, 0)
  return { total, minutes, avg: total ? minutes / total : 0, byTech }
}
