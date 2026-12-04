// Find clients by what is typed in the checkout's "Add name" box — pure, so it can be tested.
// Accents and case are ignored (typing "nguyen" finds "Nguyễn"); every typed word must appear
// at the start of a word in the name; digits are matched against the phone number instead.

export const fold = s => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim()

export function matchClients(clients, query, limit = 4) {
  const q = fold(query)
  if (q.length < 2) return []
  const digits = q.replace(/\D/g, '')
  const words = q.split(/\s+/).filter(Boolean)
  const score = c => {
    if (digits.length >= 3 && digits.length === q.replace(/\s/g, '').length) {
      return (c.phone || '').replace(/\D/g, '').includes(digits) ? 2 : -1
    }
    const name = fold(c.name)
    const parts = name.split(/\s+/)
    if (!words.every(w => parts.some(p => p.startsWith(w)))) return -1
    return name.startsWith(q) ? 0 : 1
  }
  return clients
    .map(c => ({ c, s: score(c) }))
    .filter(x => x.s >= 0)
    .sort((a, b) => a.s - b.s || String(a.c.name).localeCompare(String(b.c.name)))
    .slice(0, limit)
    .map(x => x.c)
}
