// Clients list: search, filters and sort as one pure function (tested).
// spend = Map(clientId -> total paid on non-voided slips); minVisits / minSpend = 0 means no limit.
export const VISIT_STEPS = [0, 2, 5, 10, 20]
export const SPEND_STEPS = [0, 100, 250, 500, 1000]

export function applyClientView(clients, { search = '', sortBy = 'name', filterBy = null, minVisits = 0, minSpend = 0, spend = new Map(), cutoffStr = '' } = {}) {
  const spendOf = c => spend.get(c.id) || 0
  let base = [...clients]
  if (filterBy === 'hasCredits') base = base.filter(c => (c.referral_credits || 0) > 0)
  else if (filterBy === 'neverVisited') base = base.filter(c => !c.visit_count)
  else if (filterBy === 'inactive') base = base.filter(c => !c.last_visit_date || c.last_visit_date < cutoffStr)
  if (minVisits > 0) base = base.filter(c => (c.visit_count || 0) >= minVisits)
  if (minSpend > 0) base = base.filter(c => spendOf(c) >= minSpend)
  if (search.trim()) {
    const q = search.toLowerCase()
    base = base.filter(c => (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q))
  }
  const byDate = key => (a, b) => (!a[key] && !b[key]) ? 0 : !a[key] ? 1 : !b[key] ? -1 : b[key].localeCompare(a[key])
  if (sortBy === 'visits') base.sort((a, b) => (b.visit_count || 0) - (a.visit_count || 0))
  else if (sortBy === 'spend') base.sort((a, b) => spendOf(b) - spendOf(a))
  else if (sortBy === 'lastVisit') base.sort(byDate('last_visit_date'))
  else if (sortBy === 'recentlyAdded') base.sort(byDate('created_at'))
  else base.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  return base
}
