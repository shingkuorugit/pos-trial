// Which add-ons a main service offers, and which services can't be combined —
// pure, so the walk-in checkout and (later) the booking API share one rule.
// Mirrors loadCatalog()/addonIdsFor() in api/_lib/booking.mjs (that file still
// has its own copy; keep the two in step).
//
// Inputs are plain rows straight from the db helpers:
//   services    service_catalog rows        { id, name, category, sort_order, is_active, exclusive_group }
//   categories  service_categories rows     { id, name, is_addon, also_main, hidden_online, sort_order }
//   offers      main_category_addons rows   { main_category_id, addon_category_id }
//   exclusions  main_category_addon_exclusions rows { main_category_id, addon_service_id }

import { isAddonCategory } from './serviceOrder.mjs'

export function buildAddonResolver({ services = [], categories = [], offers = [], exclusions = [] } = {}) {
  const catByName = new Map(categories.map(c => [c.name, c]))

  // Add-on status is purely the category's; a category with no row falls back to the name guess.
  const isAddon = s => (catByName.has(s.category) ? catByName.get(s.category).is_addon === true : isAddonCategory(s.category))
  // An add-on category ticked "also bookable on its own" is offered both ways.
  const isDual = s => isAddon(s) && catByName.get(s.category)?.also_main === true
  // hasTech(s) lets a caller (e.g. "does the picked tech do it?") gate dual services; default: yes.
  const isMain = (s, hasTech = () => true) => !isAddon(s) || (isDual(s) && hasTech(s))

  const offeredByCat = new Map()
  for (const r of offers) {
    if (!offeredByCat.has(r.main_category_id)) offeredByCat.set(r.main_category_id, new Set())
    offeredByCat.get(r.main_category_id).add(r.addon_category_id)
  }
  const excludedByCat = new Map()
  for (const r of exclusions) {
    if (!excludedByCat.has(r.main_category_id)) excludedByCat.set(r.main_category_id, new Set())
    excludedByCat.get(r.main_category_id).add(r.addon_service_id)
  }
  const catOrder = id => categories.find(c => c.id === id)?.sort_order ?? 0
  const usable = services.filter(s => s.is_active !== false)

  /** Ordered add-on services a main offers: its category's offered add-on categories, minus exclusions. */
  function addonsFor(main) {
    const cat = catByName.get(main.category)
    if (!cat || !isMain(main)) return []
    const offered = offeredByCat.get(cat.id)
    if (!offered?.size) return []
    const excluded = excludedByCat.get(cat.id) ?? new Set()
    return usable
      .filter(x => x.id !== main.id && isAddon(x) && catByName.has(x.category)
        && offered.has(catByName.get(x.category).id) && !excluded.has(x.id))
      .sort((a, b) => catOrder(catByName.get(a.category).id) - catOrder(catByName.get(b.category).id)
        || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
  }

  /** Menu mains in menu order: category order, then service order. Hidden-online categories are NOT dropped (the POS shows them). */
  function mains(hasTech) {
    return usable
      .filter(s => isMain(s, hasTech))
      .sort((a, b) => (catByName.get(a.category)?.sort_order ?? 0) - (catByName.get(b.category)?.sort_order ?? 0)
        || a.category.localeCompare(b.category) || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
  }

  /** The already-picked main that clashes with `main` (same exclusive_group), or null. */
  function clashWith(main, pickedMains) {
    if (!main.exclusive_group) return null
    return pickedMains.find(p => p.id !== main.id && p.exclusive_group === main.exclusive_group) ?? null
  }

  return { isAddon, isMain, addonsFor, mains, clashWith }
}
