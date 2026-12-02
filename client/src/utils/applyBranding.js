// Applies a salon's branding (utils/branding.mjs) to the page: overrides the
// brand colour CSS variables on <html> and loads the chosen Google Font.
// Each surface remembers its last brand on this device, so the next visit is
// painted in the salon's colours straight away instead of flashing pink first.
import { brandCssVars, fontCssUrl } from './branding.mjs'

export const BRAND_EVENT = 'brand-changed'
const CACHE = { staff: 'brand_cache_staff', book: 'brand_cache_book' }
let appliedKeys = []

function loadFont(fontId) {
  const href = fontCssUrl(fontId)
  if (!href) return
  if ([...document.querySelectorAll('link[data-brand-font]')].some(l => l.href === href)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.dataset.brandFont = '1'
  document.head.appendChild(link)
}

/** Use `brand` on this page (null/empty = the default pink look). */
export function applyBranding(brand, surface) {
  const root = document.documentElement
  for (const k of appliedKeys) root.style.removeProperty(k)
  const vars = brandCssVars(brand)
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  appliedKeys = Object.keys(vars)
  if (brand?.font) loadFont(brand.font)
  if (brand?.headingFont) loadFont(brand.headingFont) // booking pages only pass this
  if (surface && CACHE[surface]) {
    try {
      // Booking pages keep the whole (public) brand, so the page style is right before config loads
      const keep = surface === 'book' ? brand : { color: brand?.color, font: brand?.font }
      if (brand) localStorage.setItem(CACHE[surface], JSON.stringify(keep))
      else localStorage.removeItem(CACHE[surface])
    } catch { /* private mode: just no cache */ }
  }
}

/** The last brand this device saw for a surface, or null. */
export function cachedBrand(surface) {
  try { return JSON.parse(localStorage.getItem(CACHE[surface]) || 'null') } catch { return null }
}

/** Repaint with the last brand this device saw for a surface (before any data loads). */
export function applyCachedBranding(surface) {
  try {
    const raw = localStorage.getItem(CACHE[surface])
    if (raw) applyBranding(JSON.parse(raw))
  } catch { /* ignore */ }
}

/** Tell the staff app to reload its branding (after Admin → Branding saves). */
export function notifyBrandChanged() {
  window.dispatchEvent(new Event(BRAND_EVENT))
}
