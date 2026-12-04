// Service menu import — pure logic (no Excel library, no database), so it is tested
// and the same file works in the booking core and in the walk-in core.
//
//   buildTemplateSheets()            rows for the downloadable template
//   parseServiceSheets(sheets)       raw cell rows → structured rows (headers by name, any order)
//   buildPlan(parsed, existing, o)   decides categories (main / add-on / both), add-on offers,
//                                    exclusions, and each service's fate (new / exists / skip)
//   applyPlan(plan, api, existing)   saves it through an injected `api` (so it can be tested)
//
// The workbook has up to two sheets:
//   Services    Name | Category | Price | Length (min) | Description | Vietnamese name |
//               Pick-one group | Bookable online | Active | Quick prices
//   Categories  Category | Type (Main / Add-on / Add-on + main) | Offers add-ons |
//               Hidden online | Leave out these add-ons        (optional sheet)
// Without the Categories sheet — or with blanks — categories are worked out from their
// names ("Add Ons", "Nail Art Add-Ons"…) and every main category offers every add-on category.
// Warnings are { code, args } so the screen can show them in either language.

import { isAddonCategory, looksLikeAddonCategory } from './serviceOrder.mjs'
import { STARTER_MENU, STARTER_CATEGORIES } from './starterMenu.mjs'

export const SERVICE_HEADERS = ['Name', 'Category', 'Price', 'Length (min)', 'Description', 'Vietnamese name', 'Pick-one group', 'Bookable online', 'Active', 'Quick prices']
export const CATEGORY_HEADERS = ['Category', 'Type', 'Offers add-ons', 'Hidden online', 'Leave out these add-ons']

// ── helpers ──────────────────────────────────────────────────────────────────
const cell = v => (v == null ? '' : String(v).trim())
const norm = v => cell(v).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
const keyOf = v => norm(v)

const SERVICE_COLS = {
  name: ['name', 'service', 'service name'],
  category: ['category', 'service category'],
  price: ['price', 'cost', 'amount'],
  duration: ['length min', 'length', 'duration', 'duration min', 'minutes', 'length minutes'],
  description: ['description', 'details'],
  nameVi: ['vietnamese name', 'vietnamese', 'name vi', 'tên tiếng việt', 'tiếng việt'],
  group: ['pick one group', 'pick one', 'group', 'exclusive group', 'cant be combined with', 'can t be combined with'],
  online: ['bookable online', 'online', 'book online'],
  active: ['active', 'active yes no', 'enabled'],
  quick: ['quick prices', 'quick price'],
}
const CATEGORY_COLS = {
  name: ['category', 'name'],
  type: ['type', 'kind'],
  offers: ['offers add ons', 'offers add on', 'offers', 'add ons offered'],
  hidden: ['hidden online', 'hide online', 'hidden'],
  exclude: ['leave out these add ons', 'leave out', 'exclude', 'excludes'],
}

function findHeader(rows, cols) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const heads = (rows[i] ?? []).map(keyOf)
    const idx = {}
    for (const [field, names] of Object.entries(cols)) idx[field] = heads.findIndex(h => names.includes(h))
    if (idx.name >= 0 && (idx.category >= 0 || idx.type >= 0)) return { row: i, idx }
  }
  return null
}

const yesNo = (v, dflt) => {
  const s = norm(v)
  if (!s) return dflt
  if (['yes', 'y', 'true', '1', 'x', 'có', 'co'].includes(s)) return true
  if (['no', 'n', 'false', '0', 'không', 'khong'].includes(s)) return false
  return dflt
}

/** blank → null (skip); "ask"/"custom"/"tbd" → 0 (custom price); number → number; else NaN. */
function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : NaN
  const s = cell(v)
  if (!s) return null
  if (['ask', 'custom', 'tbd', 'varies'].includes(norm(s))) return 0
  const n = parseFloat(s.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN
}

function parseType(v) {
  const s = norm(v)
  if (!s) return null
  if (s.includes('also') || s.includes('both') || s.includes('add on main') || s.includes('addon main')) return 'both'
  if (s.startsWith('add') || s.includes('extra')) return 'addon'
  if (s.startsWith('main') || s.includes('regular') || s === 'service') return 'main'
  return null
}

const splitList = v => cell(v).split(/[,;|\n]+/).map(s => s.trim()).filter(Boolean)

// ── template ─────────────────────────────────────────────────────────────────
export function buildTemplateSheets() {
  const services = [SERVICE_HEADERS, ...STARTER_MENU.map(r => [
    r.name, r.category, '', r.duration ?? 30, r.description ?? '', r.name_vi ?? '', r.group ?? '', 'yes', 'yes', '',
  ])]
  const categories = [CATEGORY_HEADERS, ...STARTER_CATEGORIES.map(c => [
    c.name, c.type === 'addon' ? 'Add-on' : c.type === 'both' ? 'Add-on + main' : 'Main', c.offers.join(', '), 'no', '',
  ])]
  const readme = [
    ['HOW TO USE THIS FILE', 'CÁCH DÙNG TỆP NÀY'],
    [],
    ['1. Sheet "Services": one row per service. Name, Category and Price are required. A row with no price is skipped — type 0 if the price is "ask the customer".',
     '1. Trang "Services": mỗi dịch vụ một dòng. Cần có Name, Category và Price. Dòng không có giá sẽ bị bỏ qua — gõ 0 nếu giá phải hỏi khách.'],
    ['2. Length is in minutes (5 to 600). Description shows on the booking page (up to 300 characters). Vietnamese name is shown when the screen is in Vietnamese.',
     '2. Length tính bằng phút (5 đến 600). Description hiện trên trang đặt lịch (tối đa 300 ký tự). Vietnamese name hiện khi màn hình để tiếng Việt.'],
    ['3. Pick-one group: services with the same group name cannot be booked together (for example Acrylic and Gel set). Leave blank if none.',
     '3. Pick-one group: các dịch vụ cùng tên nhóm không đặt chung được (ví dụ bột và gel nguyên bộ). Để trống nếu không có.'],
    ['4. Sheet "Categories" (optional): Type is Main, Add-on, or Add-on + main (an add-on that can also be booked on its own).',
     '4. Trang "Categories" (không bắt buộc): Type là Main, Add-on, hoặc Add-on + main (dịch vụ thêm cũng đặt riêng được).'],
    ['5. "Offers add-ons": which add-on categories a main category offers, separated by commas. Blank = all add-on categories. "Leave out these add-ons": add-on service names to hide under that category.',
     '5. "Offers add-ons": nhóm dịch vụ thêm mà nhóm chính cung cấp, cách nhau bằng dấu phẩy. Để trống = tất cả. "Leave out these add-ons": tên dịch vụ thêm muốn ẩn khỏi nhóm đó.'],
    ['6. Without the Categories sheet, add-on categories are recognised by name (for example "Add Ons"). You can check and change them before anything is saved.',
     '6. Nếu không có trang Categories, nhóm dịch vụ thêm được nhận ra theo tên (ví dụ "Add Ons"). Bạn xem và đổi được trước khi lưu.'],
    ['7. Services you already have (same name and category) are skipped, so uploading again is safe.',
     '7. Dịch vụ đã có (cùng tên và nhóm) sẽ được bỏ qua, nên tải lên lại không sao.'],
  ]
  return { services, categories, readme }
}

// ── export (backup) ──────────────────────────────────────────────────────────
/**
 * The saved menu as the same three sheets as the template, so a backup can be
 * uploaded again with Import (into this or a fresh database).
 * data = { categories: service_categories rows, services: service_catalog rows,
 *          mainAddons: main_category_addons rows, exclusions: main_category_addon_exclusions rows }
 * Categories and services come out in menu order (category order, then service order).
 * Note: a main category that offers NO add-ons exports a blank "Offers add-ons",
 * which Import reads as "offers all" (the template's meaning of blank).
 */
export function buildExportSheets({ categories = [], services = [], mainAddons = [], exclusions = [] } = {}) {
  const byId = new Map(categories.map(c => [c.id, c]))
  const svcById = new Map(services.map(s => [s.id, s]))
  const byOrder = (a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.name).localeCompare(String(b.name))
  const orderedCats = [...categories].sort(byOrder)
  // A service whose category has no row yet still gets exported (after the known categories)
  const known = new Set(orderedCats.map(c => keyOf(c.name)))
  const extraNames = [...new Set(services.map(s => s.category).filter(n => n && !known.has(keyOf(n))))].sort()
  const catNames = [...orderedCats.map(c => c.name), ...extraNames]
  const rank = new Map(catNames.map((n, i) => [keyOf(n), i]))

  const rows = [...services]
    .sort((a, b) => (rank.get(keyOf(a.category)) ?? 1e9) - (rank.get(keyOf(b.category)) ?? 1e9) || byOrder(a, b))
    .map(s => [
      s.name ?? '', s.category ?? '', Number(s.price) || 0, s.duration_min ?? 30, s.description ?? '', s.name_vi ?? '',
      s.exclusive_group ?? '', s.bookable_online === false ? 'no' : 'yes', s.is_active === false ? 'no' : 'yes',
      (s.quick_prices ?? []).join(', '),
    ])

  const offersOf = id => mainAddons.filter(m => m.main_category_id === id).map(m => byId.get(m.addon_category_id)?.name).filter(Boolean)
  const leftOutOf = id => exclusions.filter(e => e.main_category_id === id).map(e => svcById.get(e.addon_service_id)?.name).filter(Boolean)
  const cats = orderedCats.map(c => [
    c.name, c.is_addon ? (c.also_main ? 'Add-on + main' : 'Add-on') : 'Main',
    c.is_addon && !c.also_main ? '' : offersOf(c.id).join(', '), c.hidden_online ? 'yes' : 'no',
    c.is_addon && !c.also_main ? '' : leftOutOf(c.id).join(', '),
  ])
  return { services: [SERVICE_HEADERS, ...rows], categories: [CATEGORY_HEADERS, ...cats], readme: buildTemplateSheets().readme }
}

// ── parse ────────────────────────────────────────────────────────────────────
/** sheets = { services: rows[][], categories?: rows[][] } → { services:[…], categories:[…], errors:[…] } */
export function parseServiceSheets(sheets) {
  const errors = []
  const out = { services: [], categories: [], errors }
  const sh = findHeader(sheets.services ?? [], SERVICE_COLS)
  if (!sh || sh.idx.category < 0) {
    errors.push({ code: 'noHeader', args: {} })
    return out
  }
  const { idx } = sh
  ;(sheets.services ?? []).slice(sh.row + 1).forEach((r, i) => {
    const name = cell(r[idx.name])
    if (!name && !cell(r[idx.category])) return // blank row
    out.services.push({
      row: sh.row + 2 + i, name, category: cell(r[idx.category]),
      priceRaw: idx.price >= 0 ? r[idx.price] : '', durationRaw: idx.duration >= 0 ? r[idx.duration] : '',
      description: idx.description >= 0 ? cell(r[idx.description]) : '', nameVi: idx.nameVi >= 0 ? cell(r[idx.nameVi]) : '',
      group: idx.group >= 0 ? cell(r[idx.group]) : '', online: idx.online >= 0 ? r[idx.online] : '', active: idx.active >= 0 ? r[idx.active] : '',
      quick: idx.quick >= 0 ? r[idx.quick] : '',
    })
  })
  const ch = sheets.categories ? findHeader(sheets.categories, CATEGORY_COLS) : null
  if (ch) {
    ;(sheets.categories ?? []).slice(ch.row + 1).forEach(r => {
      const name = cell(r[ch.idx.name])
      if (!name) return
      out.categories.push({
        name, type: ch.idx.type >= 0 ? parseType(r[ch.idx.type]) : null,
        offers: ch.idx.offers >= 0 ? splitList(r[ch.idx.offers]) : [], offersGiven: ch.idx.offers >= 0 && !!cell(r[ch.idx.offers]),
        hidden: ch.idx.hidden >= 0 ? yesNo(r[ch.idx.hidden], false) : false,
        exclude: ch.idx.exclude >= 0 ? splitList(r[ch.idx.exclude]) : [],
      })
    })
  }
  return out
}

// ── plan ─────────────────────────────────────────────────────────────────────
/**
 * existing = { categories: [{ name, is_addon, also_main, sort_order }], services: [{ name, category, sort_order }],
 *              savedOrder: [names], hasNameVi: bool }
 * opts.typeOverrides = { [categoryName]: 'main' | 'addon' | 'both' }   (the owner's choice in the preview)
 */
export function buildPlan(parsed, existing = {}, opts = {}) {
  const warnings = [...(parsed.errors ?? [])]
  const exCats = existing.categories ?? []
  const exServices = existing.services ?? []
  const exCatBy = new Map(exCats.map(c => [keyOf(c.name), c]))
  const exSvcKeys = new Set(exServices.map(s => `${keyOf(s.name)}|${keyOf(s.category)}`))
  const overrides = opts.typeOverrides ?? {}

  // services first: validate each row
  const services = parsed.services.map(s => {
    const base = { ...s, status: 'new', reason: null }
    if (!s.name) return { ...base, status: 'skip', reason: 'noName' }
    if (!s.category) return { ...base, status: 'skip', reason: 'noCategory' }
    const price = parsePrice(s.priceRaw)
    if (price === null) return { ...base, status: 'skip', reason: 'noPrice' }
    if (Number.isNaN(price)) return { ...base, status: 'skip', reason: 'badPrice' }
    let duration = parseFloat(cell(s.durationRaw))
    if (!Number.isFinite(duration) || duration <= 0) duration = 30
    const clamped = Math.min(600, Math.max(5, Math.round(duration / 5) * 5))
    const description = s.description.slice(0, 300)
    if (s.description.length > 300) warnings.push({ code: 'longDescription', args: { name: s.name } })
    const quickPrices = [...new Set(String(s.quick ?? '').split(/[,;/\s]+/).map(Number).filter(n => n > 0))].sort((a, b) => a - b)
    return { ...base, price, duration: clamped, description, quickPrices, online: yesNo(s.online, true), isActive: yesNo(s.active, true) }
  })

  // categories: the sheet's order first, then any that only appear on services
  const catList = []
  const seen = new Set()
  const addCat = (name, sheet) => {
    const k = keyOf(name)
    if (!k || seen.has(k)) return
    seen.add(k); catList.push({ name: exCatBy.get(k)?.name ?? name, sheet })
  }
  parsed.categories.forEach(c => addCat(c.name, c))
  services.forEach(s => { if (s.category) addCat(s.category, null) })

  const categories = catList.map(({ name, sheet }) => {
    const k = keyOf(name)
    const ex = exCatBy.get(k)
    if (ex) {
      const type = ex.is_addon ? (ex.also_main ? 'both' : 'addon') : 'main'
      return { name, isNew: false, type, typeSource: 'existing', offers: [], offersSource: 'existing', hidden: false, exclude: [] }
    }
    let type = overrides[name] ?? sheet?.type ?? null
    let typeSource = overrides[name] ? 'chosen' : sheet?.type ? 'sheet' : 'guessed'
    if (!type) {
      if (isAddonCategory(name)) type = 'addon'
      else if (looksLikeAddonCategory(name)) { type = 'addon'; warnings.push({ code: 'looksAddon', args: { name } }) }
      else type = 'main'
    }
    return { name, isNew: true, type, typeSource, offers: [], offersSource: 'none', hidden: !!sheet?.hidden, exclude: sheet?.exclude ?? [], offersGiven: !!sheet?.offersGiven, offersRaw: sheet?.offers ?? [] }
  })

  // which add-on categories each new main (or add-on+main) category offers
  const addonCats = categories.filter(c => c.type !== 'main')
  for (const c of categories) {
    if (!c.isNew || c.type === 'addon') continue
    const others = addonCats.filter(a => keyOf(a.name) !== keyOf(c.name))
    if (c.offersGiven) {
      const names = []
      for (const wanted of c.offersRaw) {
        const hit = others.find(a => keyOf(a.name) === keyOf(wanted))
        if (hit) names.push(hit.name); else warnings.push({ code: 'offerUnknown', args: { category: c.name, name: wanted } })
      }
      c.offers = [...new Set(names)]; c.offersSource = 'sheet'
    } else if (others.length) {
      c.offers = others.map(a => a.name); c.offersSource = 'default'
    }
  }
  // exclusions must name add-on services in the file
  const addonNames = new Set(services.filter(s => s.status === 'new' && categories.find(c => keyOf(c.name) === keyOf(s.category))?.type !== 'main').map(s => keyOf(s.name)))
  for (const c of categories) {
    if (!c.exclude?.length) continue
    c.exclude = c.exclude.filter(n => (addonNames.has(keyOf(n)) ? true : (warnings.push({ code: 'excludeUnknown', args: { category: c.name, name: n } }), false)))
  }

  // canonical category casing + "already on file"
  for (const s of services) {
    if (s.status !== 'new') continue
    s.category = categories.find(c => keyOf(c.name) === keyOf(s.category))?.name ?? s.category
    if (exSvcKeys.has(`${keyOf(s.name)}|${keyOf(s.category)}`)) { s.status = 'exists'; continue }
    const dupe = services.find(o => o !== s && o.status === 'new' && keyOf(o.name) === keyOf(s.name) && keyOf(o.category) === keyOf(s.category) && o.row < s.row)
    if (dupe) { s.status = 'skip'; s.reason = 'duplicateRow' }
  }

  const counts = {
    newServices: services.filter(s => s.status === 'new').length,
    existing: services.filter(s => s.status === 'exists').length,
    skipped: services.filter(s => s.status === 'skip').length,
    newCategories: categories.filter(c => c.isNew).length,
  }
  return { categories, services, warnings, counts, hasNameVi: !!existing.hasNameVi, fresh: exCats.length === 0 && exServices.length === 0 }
}

// ── apply ────────────────────────────────────────────────────────────────────
/**
 * api = { ensureCategories(names), getCategories(), saveCategory(id, patch), addService(row),
 *         getServices(), setMainCategoryAddons(mainId, addonIds), setCategoryExclusions(mainId, serviceIds),
 *         updateSettings(obj) }
 * Returns { addedServices, addedCategories, failed: [{ name, message }], notes: [codes] }.
 */
export async function applyPlan(plan, api, existing = {}) {
  const result = { addedServices: 0, addedCategories: 0, failed: [], notes: [] }
  const newCats = plan.categories.filter(c => c.isNew)
  const exCats = existing.categories ?? []
  let nextOrder = Math.max(0, ...exCats.map(c => Number(c.sort_order) || 0)) + 10

  // 1. categories (type, hidden, order)
  if (newCats.length) {
    await api.ensureCategories(newCats.map(c => c.name))
    const rows = await api.getCategories()
    for (const c of newCats) {
      const row = rows.find(r => keyOf(r.name) === keyOf(c.name))
      if (!row) { result.failed.push({ name: c.name, message: 'category' }); continue }
      const patch = { is_addon: c.type !== 'main', hidden_online: !!c.hidden, sort_order: nextOrder }
      nextOrder += 10
      try { await api.saveCategory(row.id, c.type === 'both' ? { ...patch, also_main: true } : patch) }
      catch {
        if (c.type === 'both') { try { await api.saveCategory(row.id, patch); result.notes.push('noAlsoMain') } catch (e) { result.failed.push({ name: c.name, message: e.message }) } }
        else result.failed.push({ name: c.name, message: 'category' })
      }
      result.addedCategories++
    }
  }

  // 2. services, in file order
  const sortNext = {}
  for (const s of existing.services ?? []) sortNext[keyOf(s.category)] = Math.max(sortNext[keyOf(s.category)] ?? -1, Number(s.sort_order) || 0)
  for (const s of plan.services.filter(x => x.status === 'new')) {
    const cat = plan.categories.find(c => keyOf(c.name) === keyOf(s.category))
    const k = keyOf(s.category)
    sortNext[k] = (sortNext[k] ?? -1) + 1
    const row = {
      name: s.name, category: s.category, price: s.price, is_active: s.isActive, description: s.description || null,
      duration_min: s.duration, bookable_online: s.online, quick_prices: s.price > 0 ? [] : s.quickPrices,
      exclusive_group: cat?.type === 'addon' ? null : (s.group || null), sort_order: sortNext[k],
    }
    if (plan.hasNameVi && s.nameVi) row.name_vi = s.nameVi
    try {
      const saved = await api.addService(row)
      if (!saved) throw new Error('not saved')
      result.addedServices++
    } catch (e) {
      result.failed.push({ name: s.name, message: e.message || 'not saved' })
    }
  }

  // 3. which add-on categories each new main category offers, and what it leaves out
  const catRows = await api.getCategories()
  const svcRows = await api.getServices()
  for (const c of newCats.filter(x => x.type !== 'addon')) {
    const row = catRows.find(r => keyOf(r.name) === keyOf(c.name))
    if (!row) continue
    const ids = c.offers.map(n => catRows.find(r => keyOf(r.name) === keyOf(n))?.id).filter(Boolean)
    if (ids.length) await api.setMainCategoryAddons(row.id, ids)
    const exclIds = (c.exclude ?? []).map(n => svcRows.find(sv => keyOf(sv.name) === keyOf(n))?.id).filter(Boolean)
    if (exclIds.length) await api.setCategoryExclusions(row.id, exclIds)
  }

  // 4. a brand-new salon: the menu order = the file's order
  if (plan.fresh && newCats.length) await api.updateSettings({ booking_category_order: JSON.stringify(plan.categories.map(c => c.name)) })
  return result
}
