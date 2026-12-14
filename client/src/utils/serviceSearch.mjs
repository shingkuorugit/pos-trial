// Big-button checkout search: type part of a name, category or a price and get every matching service.
//   "bio"  -> Biogel, Bionail, Tribio …      "40" -> anything priced $40 (40 / 40.00) or with 40 in its name
// Words are all required ("gel mani" finds "Gel Manicure"); case and accents are ignored.
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/** nameOf(service) lets the caller search the name the screen shows (Vietnamese name on a Vietnamese device). */
export function searchServices(services, query, nameOf = s => s.name) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return services.filter(s => {
    const hay = fold(`${nameOf(s)} ${s.name} ${s.category ?? ''}`)
    const price = Number(s.price) || 0
    return words.every(w => {
      if (hay.includes(w)) return true
      // A number also finds services that cost exactly that: "40" or "40.00" -> $40
      const n = Number(w.replace(/^\$/, ''))
      return w !== '' && Number.isFinite(n) && /^\$?\d+(\.\d+)?$/.test(w) && price > 0 && Math.abs(price - n) < 0.005
    })
  })
}
