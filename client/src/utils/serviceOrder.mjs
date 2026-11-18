// Display order of categories and services on the booking page — pure, shared
// by the Appointment Settings page and the public booking API.
//
// Categories: the owner's saved order (app_settings.booking_category_order,
// a JSON array of names) first; any category not in it after, alphabetically,
// with add-on / extra categories always at the end.
// Services: service_catalog.sort_order within a category, then name.

const ADDON_RE = /add[\s-]?ons?\b|extras?\b/i

// A category whose services are add-ons by default (no need to tick each one).
// Matches "Add ons", "Add-on", "Addons", "ADD ON" — the whole name, not "Extras".
const ADDON_CATEGORY_RE = /^\s*add[\s_-]?ons?\s*$/i
export function isAddonCategory(category) {
  return ADDON_CATEGORY_RE.test(String(category ?? ''))
}

// A looser signal than isAddonCategory: the name merely contains "add" (e.g.
// "Nail Art Add-Ons", "Add-On Services", "Addon Menu") — not confident enough
// to apply automatically (could be a false positive like "Additional"), but
// worth asking the owner to confirm. Used by the Fresha appointment import
// wizard to flag categories isAddonCategory's exact match would miss.
const LOOSE_ADD_RE = /add/i
export function looksLikeAddonCategory(category) {
  const name = String(category ?? '')
  return LOOSE_ADD_RE.test(name) && !isAddonCategory(name)
}

export function parseCategoryOrder(raw) {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(arr) ? arr.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function orderCategories(categories, savedOrder = []) {
  const pos = c => { const i = savedOrder.indexOf(c); return i === -1 ? Infinity : i }
  return [...new Set(categories)].sort((a, b) =>
    pos(a) - pos(b) ||
    Number(ADDON_RE.test(a)) - Number(ADDON_RE.test(b)) ||
    a.localeCompare(b))
}

export function sortServices(services, savedOrder = []) {
  const cats = orderCategories(services.map(s => s.category), savedOrder)
  const ci = new Map(cats.map((c, i) => [c, i]))
  return [...services].sort((a, b) =>
    ci.get(a.category) - ci.get(b.category) ||
    (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
    a.name.localeCompare(b.name))
}
