// ─────────────────────────────────────────────────────────────────────────────
// Salon branding (Admin → Branding): one main colour, a font and a few lines of
// booking-page text, stored as app_settings keys. Pure — shared by the staff
// app, the public booking pages and the booking API (api/_lib/booking.mjs).
//
// How the colour works: the whole app uses Tailwind's pink scale for its brand
// colour (bg-pink-600, text-pink-700, …). Tailwind v4 builds every one of those
// utilities from a CSS variable (--color-pink-600 …), so overriding those
// variables recolours the whole app without touching any component.
// Status colours (red / green / amber) are separate scales and never change.
// ─────────────────────────────────────────────────────────────────────────────

export const BRAND_KEYS = [
  'brand_color', 'brand_font', 'brand_staff', 'book_headline', 'book_welcome', 'book_footer',
  // Booking page style (booking pages only — never the staff app)
  'book_style', 'book_heading_font', 'book_button', 'book_shape', 'book_bg', 'book_glow', 'book_accent', 'book_topbar', 'book_logo_big',
]

export const TEXT_LIMITS = { headline: 80, welcome: 400, footer: 300, topbar: 120 }

/**
 * Fonts an owner can pick: all free Google Fonts, chosen to be readable as
 * body text. `id` is what's stored in app_settings.brand_font ('' = default).
 */
export const BRAND_FONTS = [
  { id: 'inter',      family: 'Inter',              kind: 'sans',    google: 'Inter:wght@400;500;600;700' },
  { id: 'poppins',    family: 'Poppins',            kind: 'sans',    google: 'Poppins:wght@400;500;600;700' },
  { id: 'montserrat', family: 'Montserrat',         kind: 'sans',    google: 'Montserrat:wght@400;500;600;700' },
  { id: 'dmsans',     family: 'DM Sans',            kind: 'sans',    google: 'DM+Sans:wght@400;500;600;700' },
  { id: 'lato',       family: 'Lato',               kind: 'sans',    google: 'Lato:wght@400;700' },
  { id: 'opensans',   family: 'Open Sans',          kind: 'sans',    google: 'Open+Sans:wght@400;500;600;700' },
  { id: 'roboto',     family: 'Roboto',             kind: 'sans',    google: 'Roboto:wght@400;500;700' },
  { id: 'raleway',    family: 'Raleway',            kind: 'sans',    google: 'Raleway:wght@400;500;600;700' },
  { id: 'josefin',    family: 'Josefin Sans',       kind: 'sans',    google: 'Josefin+Sans:wght@400;500;600;700' },
  { id: 'nunito',     family: 'Nunito',             kind: 'rounded', google: 'Nunito:wght@400;600;700' },
  { id: 'quicksand',  family: 'Quicksand',          kind: 'rounded', google: 'Quicksand:wght@400;500;600;700' },
  { id: 'playfair',   family: 'Playfair Display',   kind: 'serif',   google: 'Playfair+Display:ital,wght@0,400;0,600;0,700;1,400;1,600' },
  { id: 'lora',       family: 'Lora',               kind: 'serif',   google: 'Lora:wght@400;500;600;700' },
  { id: 'cormorant',  family: 'Cormorant Garamond', kind: 'serif',   google: 'Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,500' },
]

/** Extra fonts for booking-page headings only (too decorative for body text). */
export const DISPLAY_FONTS = [
  { id: 'instrument', family: 'Instrument Serif',  kind: 'serif', google: 'Instrument+Serif:ital@0;1' },
  { id: 'dmserif',    family: 'DM Serif Display',  kind: 'serif', google: 'DM+Serif+Display:ital@0;1' },
  { id: 'bodoni',     family: 'Bodoni Moda',       kind: 'serif', google: 'Bodoni+Moda:ital,wght@0,500;0,700;1,500' },
]
export const HEADING_FONTS = [...DISPLAY_FONTS, ...BRAND_FONTS]
const FONT_BY_ID = new Map(HEADING_FONTS.map(f => [f.id, f]))
const BODY_FONT_IDS = new Set(BRAND_FONTS.map(f => f.id))

export function fontById(id) { return FONT_BY_ID.get(id) ?? null }

/** Google Fonts stylesheet URL for one font (null for the default system font). */
export function fontCssUrl(id) {
  const f = fontById(id)
  return f ? `https://fonts.googleapis.com/css2?family=${f.google}&display=swap` : null
}

/** CSS font-family value for a font id (null = keep the default). */
export function fontStack(id) {
  const f = fontById(id)
  if (!f) return null
  return f.kind === 'serif' ? `"${f.family}", Georgia, serif` : `"${f.family}", system-ui, -apple-system, sans-serif`
}

const SERIF_HINTS = /serif|garamond|times|georgia|didot|bodoni|baskerville|caslon|playfair|libre|cormorant|lora|merriweather|crimson|cinzel|prata|marcellus|tenor|gilda|bellefair|italiana|spectral|eb |noto serif|dm serif|abril|old standard|cardo/i
const SCRIPT_HINTS = /script|vibes|dancing|pacifico|allura|parisienne|sacramento|satisfy|tangerine|alex brush|pinyon|great|signature|handwrit|calligraph/i
const ROUNDED_HINTS = /nunito|quicksand|varela|rounded|comfortaa|fredoka|baloo|mplus rounded/i

/**
 * The font from our list for a font name found on a website: the same font if
 * we have it, otherwise the closest style. Returns { id, exact }.
 */
export function matchFont(name, { heading = false } = {}) {
  const n = String(name ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase()
  if (!n) return null
  const exact = (heading ? HEADING_FONTS : BRAND_FONTS).find(f => f.family.toLowerCase() === n)
  if (exact) return { id: exact.id, exact: true }
  if (SCRIPT_HINTS.test(n)) return { id: 'playfair', exact: false } // script fonts are unreadable as body text
  if (heading && /instrument|condensed|compressed|narrow|tall/i.test(n)) return { id: 'instrument', exact: false }
  if (heading && /didot|bodoni|vogue|fashion/i.test(n)) return { id: 'bodoni', exact: false }
  if (SERIF_HINTS.test(n)) return { id: /garamond|cormorant|didot|bodoni/i.test(n) ? 'cormorant' : heading ? 'playfair' : 'lora', exact: false }
  if (ROUNDED_HINTS.test(n)) return { id: 'nunito', exact: false }
  if (/montserrat|gotham|proxima|futura|avenir|century gothic|brandon/i.test(n)) return { id: 'montserrat', exact: false }
  if (/poppins|gilroy|circular|sofia|product sans|manrope/i.test(n)) return { id: 'poppins', exact: false }
  return { id: 'inter', exact: false }
}

// ── Colour maths (sRGB) ──────────────────────────────────────────────────────

/** '#abc' / '#aabbcc' / 'aabbcc' → '#aabbcc' (lowercase), or null. */
export function normalizeHex(value) {
  let h = String(value ?? '').trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(h)) h = h.split('').map(c => c + c).join('')
  return /^[0-9a-f]{6}$/.test(h) ? `#${h}` : null
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex)
  if (!h) return null
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
}

function mix(rgb, target, amount) {
  return rgb.map((v, i) => v + (target[i] - v) * amount)
}

function channel(v) {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of an [r,g,b]. */
export function luminance(rgb) {
  const [r, g, b] = rgb.map(channel)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio between two [r,g,b]. */
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

/** HSL saturation (0–1) and lightness (0–1) of an [r,g,b] — used to skip greys. */
export function satLight(rgb) {
  const [r, g, b] = rgb.map(v => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
  return { s, l }
}

/** [r,g,b] ↔ [h (0–360), s (0–1), l (0–1)] */
function rgbToHsl(rgb) {
  const [r, g, b] = rgb.map(v => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}
function hslToRgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [r, g, b].map(v => (v + m) * 255)
}

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]
const MIN_CONTRAST = 4.5 // white button text on the brand colour must be readable

/**
 * The 50–950 shade scale for one brand colour. Shade 600 (buttons, links) is
 * the brand colour itself, darkened only as much as needed for white text on
 * it to stay readable. Returns { shades: {50: '#…', …}, adjusted: bool }.
 */
export function brandPalette(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return null
  let base = rgb
  let adjusted = false
  // Too light for white text: lower the lightness only, so the hue stays the same
  if (contrast(base, WHITE) < MIN_CONTRAST) {
    const [h, sat, l0] = rgbToHsl(rgb)
    for (let l = l0; l > 0 && contrast(base, WHITE) < MIN_CONTRAST; l -= 0.01) base = hslToRgb([h, sat, l])
    adjusted = true
  }
  const lighter = { 50: 0.93, 100: 0.86, 200: 0.72, 300: 0.54, 400: 0.32, 500: 0.14 }
  const darker = { 700: 0.16, 800: 0.32, 900: 0.46, 950: 0.62 }
  const shades = { 600: rgbToHex(base) }
  for (const [k, a] of Object.entries(lighter)) shades[k] = rgbToHex(mix(base, WHITE, a))
  for (const [k, a] of Object.entries(darker)) shades[k] = rgbToHex(mix(base, BLACK, a))
  return { shades, adjusted }
}

export const SHADE_KEYS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

/**
 * CSS custom properties that apply a brand: Tailwind's pink scale (the app's
 * brand colour) + --brand-font (read by body in index.css). An empty brand
 * returns {} (= the default pink look).
 */
export function brandCssVars(brand) {
  const vars = {}
  const pal = brand?.color ? brandPalette(brand.color) : null
  if (pal) for (const k of SHADE_KEYS) vars[`--color-pink-${k}`] = pal.shades[k]
  const stack = fontStack(brand?.font)
  if (stack) vars['--brand-font'] = stack
  return vars
}

const clip = (v, n) => String(v ?? '').replace(/\s+$/g, '').slice(0, n)

/** The branding settings from an app_settings object (values may be numbers/null). */
export function brandFromSettings(s = {}) {
  const font = String(s.brand_font ?? '')
  return {
    color: normalizeHex(s.brand_color) ?? '',
    font: BODY_FONT_IDS.has(font) ? font : '',
    // Staff app uses the brand too unless the owner switched it off.
    staff: String(s.brand_staff ?? 'true') !== 'false',
    headline: clip(s.book_headline === null ? '' : s.book_headline, TEXT_LIMITS.headline),
    welcome: clip(s.book_welcome === null ? '' : s.book_welcome, TEXT_LIMITS.welcome),
    footer: clip(s.book_footer === null ? '' : s.book_footer, TEXT_LIMITS.footer),
    logoUrl: /^https?:\/\//i.test(String(s.salon_logo_url ?? '')) ? String(s.salon_logo_url) : '',
    ...bookStyleFromSettings(s),
  }
}

// ── Booking page style (booking pages only) ─────────────────────────────────

export const BUTTONS = ['brand', 'black', 'outline']
export const SHAPES = ['pill', 'rounded', 'square']

/** Parse the stored glow colours (JSON array of up to 3 hex). */
export function parseGlow(v) {
  try {
    const arr = JSON.parse(String(v ?? ''))
    return Array.isArray(arr) ? arr.filter(v => /^#/.test(String(v))).map(normalizeHex).filter(Boolean).slice(0, 3) : []
  } catch { return [] }
}

function bookStyleFromSettings(s) {
  const heading = String(s.book_heading_font ?? '')
  return {
    style: BOOK_STYLES.some(x => x.id === s.book_style) ? s.book_style : 'classic',
    headingFont: fontById(heading) ? heading : '',
    button: BUTTONS.includes(s.book_button) ? s.book_button : 'brand',
    shape: SHAPES.includes(s.book_shape) ? s.book_shape : 'rounded',
    bg: normalizeHex(s.book_bg) ?? '',
    glow: parseGlow(s.book_glow),
    accent: normalizeHex(s.book_accent) ?? '',
    topbar: clip(s.book_topbar === null ? '' : s.book_topbar, TEXT_LIMITS.topbar),
    logoBig: String(s.book_logo_big ?? 'false') === 'true',
  }
}

/**
 * Ready-made booking page looks. `make(color, site)` returns the style fields
 * for a brand colour + what the website reader found (site may be null), so a
 * look always fits the salon's own colours.
 */
export const BOOK_STYLES = [
  {
    id: 'classic',
    make: () => ({ headingFont: '', button: 'brand', shape: 'rounded', bg: '', glow: [], accent: '' }),
  },
  {
    id: 'editorial', // tall serif headings, black pill buttons, warm off-white, soft colour glows
    make: (color, site) => ({
      headingFont: site?.headingFont || 'instrument', button: 'black', shape: 'pill', bg: '#f7f5f2',
      glow: site?.glow?.length ? site.glow : pastelsFor(color), accent: site?.accent || shiftHue(color, 40),
    }),
  },
  {
    id: 'elegant', // classic serif, square-ish corners, cream page
    make: (color, site) => ({
      headingFont: site?.headingFont && fontById(site.headingFont)?.kind === 'serif' ? site.headingFont : 'cormorant',
      button: 'brand', shape: 'square', bg: '#faf7f2', glow: [], accent: '',
    }),
  },
  {
    id: 'pastel', // rounded friendly font, pill buttons, tinted page with colour glows
    make: (color, site) => ({
      headingFont: 'quicksand', button: 'brand', shape: 'pill',
      bg: color ? rgbToHex(mix(hexToRgb(color), WHITE, 0.95)) : '#fdf7fa',
      glow: site?.glow?.length ? site.glow : pastelsFor(color), accent: site?.accent || shiftHue(color, -35),
    }),
  },
  {
    id: 'bold', // strong sans headings, black square buttons, plain white
    make: () => ({ headingFont: 'montserrat', button: 'black', shape: 'square', bg: '#ffffff', glow: [], accent: '' }),
  },
]

/** Three soft glow colours from one brand colour (itself + two neighbouring hues). */
export function pastelsFor(color) {
  const base = color || '#db2777'
  return [0, 120, -60].map(d => {
    const [h, sat] = rgbToHsl(hexToRgb(shiftHue(base, d)))
    return rgbToHex(hslToRgb([h, Math.max(0.55, sat * 0.8), 0.84]))
  })
}

/** The same colour with its hue turned by `deg`. */
export function shiftHue(color, deg) {
  const rgb = hexToRgb(color || '#db2777')
  const [h, s, l] = rgbToHsl(rgb)
  return rgbToHex(hslToRgb([((h + deg) % 360 + 360) % 360, s, l]))
}

/**
 * Props for the booking pages' outer wrapper: CSS variables + data attributes
 * read by the `.book-themed` rules in index.css. Used by BookShell and the
 * Branding preview, so both always look the same.
 */
export function bookThemeProps(brand) {
  const b = brand ?? {}
  const style = {}
  if (b.bg) style['--book-bg'] = b.bg
  const hf = fontStack(b.headingFont)
  if (hf) style['--book-heading-font'] = hf
  // Display fonts only come in one weight: don't fake-bold them
  if (DISPLAY_FONTS.some(f => f.id === b.headingFont)) style['--book-heading-weight'] = '400'
  if (b.accent) style['--book-accent-b'] = b.accent
  return { className: 'book-themed', style, 'data-shape': b.shape || 'rounded', 'data-button': b.button || 'brand', 'data-glass': b.bg || b.glow?.length ? '1' : undefined }
}

/** Phone numbers in a line of text → [{ text, tel? }] pieces (for tappable top-bar numbers). */
export function splitPhones(text) {
  const out = []
  const re = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g
  let last = 0, m
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: m[0], tel: m[0].replace(/[^\d+]/g, '') })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** Headline with *starred* words → [{ text, accent }] pieces. */
export function splitAccent(text) {
  return String(text ?? '').split(/\*([^*]+)\*/).map((t, i) => ({ text: t, accent: i % 2 === 1 })).filter(p => p.text)
}

/** A few starting colours for owners without a website. */
export const COLOR_PRESETS = ['#db2777', '#be123c', '#9d174d', '#7c3aed', '#4f46e5', '#0e7490', '#0f766e', '#15803d', '#b45309', '#a16207', '#78716c', '#1f2937']
