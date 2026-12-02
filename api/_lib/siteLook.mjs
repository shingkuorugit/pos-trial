// ─────────────────────────────────────────────────────────────────────────────
// "Get my website's look" (Admin → Branding). Owner-only: reads the salon's own
// public website and suggests colours, fonts, a logo and text for the booking
// page. Nothing is saved here — the owner picks from the suggestions.
//
// This fetches a URL someone typed, so it is locked down against being used to
// reach private systems (SSRF):
//   • owner login required (same check as api/users.js)
//   • http/https only, ports 80/443 only, no user:pass@ in the URL
//   • every hostname is resolved and EVERY address must be public — checked in
//     the socket's own DNS lookup, so a DNS answer can't change between the
//     check and the connection; IP literals are checked too
//   • redirects followed by hand (max 4), each one re-checked
//   • short timeouts and size caps; GET only, no cookies or auth sent
// ─────────────────────────────────────────────────────────────────────────────
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import net from 'node:net'
import zlib from 'node:zlib'
import { matchFont, normalizeHex, rgbToHex, satLight, fontById } from '../../client/src/utils/branding.mjs'

const PAGE_MAX = 1_500_000
const CSS_MAX = 600_000
const IMAGE_MAX = 3_000_000
const TIMEOUT_MS = 6000
const MAX_REDIRECTS = 4
const UA = 'Mozilla/5.0 (compatible; SalonBrandingBot/1.0)'

// ── Address checks ──────────────────────────────────────────────────────────

function ipv4ToInt(ip) {
  return ip.split('.').reduce((n, p) => (n << 8) + Number(p), 0) >>> 0
}
const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0])

/** True only for a public, routable unicast address. */
export function isPublicIp(ip) {
  const kind = net.isIP(ip)
  if (kind === 4) {
    const n = ipv4ToInt(ip)
    return !V4_BLOCKED.some(([base, mask]) => ((n & mask) >>> 0) === base)
  }
  if (kind === 6) {
    const v = ip.toLowerCase()
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isPublicIp(mapped[1])
    // Only global unicast (2000::/3); excludes ::1, ::, fc00::/7, fe80::/10, multicast, mapped/compat forms
    if (!/^[23][0-9a-f]{0,3}:/.test(v)) return false
    if (v.startsWith('2001:db8') || v.startsWith('2002:') || /^2001:0{0,4}:/.test(v)) return false // docs, 6to4, Teredo
    return true
  }
  return false
}

class LookError extends Error {}

/** DNS lookup that refuses to hand back any non-public address. */
function safeLookup(hostname, options, callback) {
  if (typeof options === 'function') { callback = options; options = {} }
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
    if (err) return callback(err)
    if (!addrs?.length || addrs.some(a => !isPublicIp(a.address))) {
      return callback(new LookError('That address points to a private network.'))
    }
    if (options?.all) return callback(null, addrs)
    callback(null, addrs[0].address, addrs[0].family)
  })
}

/** Parse + vet a user-typed URL. Throws LookError with a friendly message. */
export function checkUrl(raw, base) {
  let u
  try { u = new URL(String(raw ?? '').trim(), base) } catch { throw new LookError('That doesn\'t look like a website address.') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new LookError('Only http:// or https:// addresses can be read.')
  if (u.username || u.password) throw new LookError('That address isn\'t allowed.')
  if (u.port && u.port !== '80' && u.port !== '443') throw new LookError('That address isn\'t allowed.')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host) && !isPublicIp(host)) throw new LookError('That address points to a private network.')
  if (!host.includes('.') || /\.(local|localhost|internal|lan|home|corp)$/i.test(host) || host === 'localhost') {
    throw new LookError('That address isn\'t a public website.')
  }
  return u
}

/** One GET with the checks above. Resolves { body: Buffer, type, url }. */
function getOnce(u, maxBytes, accept, truncate) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.request(u, {
      method: 'GET',
      lookup: safeLookup,
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' },
      timeout: TIMEOUT_MS,
    }, res => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume()
        return resolve({ redirect: res.headers.location })
      }
      if (status >= 400) { res.resume(); return reject(new LookError(`The website answered with an error (${status}).`)) }
      const declared = Number(res.headers['content-length'] || 0)
      if (declared > maxBytes && !truncate) { res.destroy(); return reject(new LookError('That file is too large.')) }

      let stream = res
      const enc = String(res.headers['content-encoding'] || '').toLowerCase()
      if (enc === 'gzip') stream = res.pipe(zlib.createGunzip())
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate())
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress())

      const chunks = []
      let size = 0
      const type = String(res.headers['content-type'] || '').toLowerCase()
      stream.on('data', c => {
        size += c.length
        if (size <= maxBytes) { chunks.push(c); return }
        res.destroy(); stream.destroy?.()
        // Web pages: the first part is enough (the <head> has what we need)
        if (truncate) resolve({ body: Buffer.concat(chunks), type })
        else reject(new LookError('That file is too large.'))
      })
      stream.on('end', () => resolve({ body: Buffer.concat(chunks), type }))
      stream.on('error', () => reject(new LookError('Couldn\'t read that website.')))
    })
    // Hard limit for the whole request (the socket timeout only catches silence)
    const hard = setTimeout(() => req.destroy(new LookError('That website took too long to answer.')), TIMEOUT_MS + 2000)
    req.on('close', () => clearTimeout(hard))
    req.on('timeout', () => req.destroy(new LookError('That website took too long to answer.')))
    req.on('error', err => reject(err instanceof LookError ? err : new LookError('Couldn\'t reach that website.')))
    req.end()
  })
}

/** GET with manual, re-checked redirects. */
export async function safeFetch(raw, { maxBytes, accept = '*/*', base, truncate = false } = {}) {
  let u = checkUrl(raw, base)
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const r = await getOnce(u, maxBytes, accept, truncate)
    if (!r.redirect) return { ...r, url: u.href }
    u = checkUrl(r.redirect, u.href)
  }
  throw new LookError('That website redirects too many times.')
}

// ── Parsing (pure) ──────────────────────────────────────────────────────────

const decode = s => String(s ?? '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .trim()

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? '') : ''
}

function metaContent(html, keys) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop')).toLowerCase()
    if (keys.includes(k)) {
      const v = attr(tag, 'content')
      if (v) return v
    }
  }
  return ''
}

/** CSS colour string → [r,g,b] or null (alpha below 0.5 counts as no colour). */
export function parseCssColor(v) {
  const s = String(v ?? '').trim().toLowerCase()
  let m = s.match(/^#([0-9a-f]{3,8})\b/)
  if (m) {
    let h = m[1]
    if (h.length === 4 || h.length === 8) {
      const a = h.length === 4 ? parseInt(h[3] + h[3], 16) : parseInt(h.slice(6, 8), 16)
      if (a < 128) return null
      h = h.length === 4 ? h.slice(0, 3) : h.slice(0, 6)
    }
    if (h.length !== 3 && h.length !== 6) return null
    const hex = normalizeHex(h)
    return hex ? [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) : null
  }
  m = s.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)/)
  if (m) {
    if (m[4] !== undefined) {
      const a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
      if (a < 0.5) return null
    }
    return [m[1], m[2], m[3]].map(n => Math.min(255, Number(n)))
  }
  m = s.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/) // Wix-style "--color_11: 31,58,92"
  if (m) return [m[1], m[2], m[3]].map(n => Math.min(255, Number(n)))
  return null
}

const BRANDY_VAR = /primary|brand|accent|main|theme|button|btn|highlight|link/i
const GENERIC_FONTS = /^(inherit|initial|unset|revert|serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|blinkmacsystemfont|ui-sans-serif|ui-serif|ui-monospace|arial|helvetica|helvetica neue|segoe ui|roboto fallback|times new roman|times|courier new|courier|verdana|tahoma|apple color emoji|segoe ui emoji|segoe ui symbol|noto color emoji|var\(.*)$/i
const ICON_FONTS = /awesome|icon|dashicons|eicons|glyph|material|fa-|fontello|ionicons|slick|swiper|etmodules|elementskit|wp-|woocommerce|star|social/i

/**
 * A font-family name as a person would write it, or '' for generic/icon fonts.
 * Handles build-tool names like "__Instrument_Serif_3a1f2c" (Next.js fonts).
 */
export function cleanFontName(raw) {
  let n = String(raw ?? '').trim().replace(/^["']|["']$/g, '')
  if (/^_/.test(n) || /_[0-9a-f]{5,}$/i.test(n)) {
    n = n.replace(/^_+/, '').replace(/_[0-9a-f]{5,}$/i, '').replace(/_/g, ' ')
  }
  n = n.replace(/\s+fallback$/i, '').trim()
  if (!n || /\d|var\(|\/|^-/.test(n) || GENERIC_FONTS.test(n) || ICON_FONTS.test(n) || n.length >= 40) return ''
  return n
}

/**
 * Colour + font tallies from CSS text. Background-ish colours and
 * "primary/brand/accent" custom properties weigh more than plain text colours.
 */
export function tallyCss(css, colors, fonts) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, '')
  const declRe = /([-\w]+)\s*:\s*([^;{}]+)/g
  let m
  while ((m = declRe.exec(text))) {
    const prop = m[1].toLowerCase()
    const value = m[2].trim()
    if (prop === 'font-family' || prop === 'font') {
      const famPart = prop === 'font' ? value.replace(/^.*?\d[\w.%/]*\s+/, '') : value
      const first = cleanFontName(famPart.split(',')[0])
      if (first) fonts.set(first, (fonts.get(first) ?? 0) + 1)
      continue
    }
    let weight = 0
    if (prop.startsWith('--')) weight = BRANDY_VAR.test(prop) ? 8 : 2
    else if (/^background(-color)?$/.test(prop)) weight = 3
    else if (/^(border(-\w+)?-color|border|outline-color|fill|stroke)$/.test(prop)) weight = 1
    else if (prop === 'color') weight = 1
    if (!weight) continue
    const found = value.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/gi) ?? []
    for (const c of found) {
      const rgb = parseCssColor(c)
      if (!rgb) continue
      const { s, l } = satLight(rgb)
      if (s < 0.18 || l > 0.93 || l < 0.1) continue // skip white, black and greys
      const hex = rgbToHex(rgb)
      colors.set(hex, (colors.get(hex) ?? 0) + weight)
    }
  }
}

function dist(a, b) {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16))
  return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2])
}

/** Top distinct colours: near-identical shades merged into the heaviest one. */
export function rankColors(colors, limit = 6) {
  const sorted = [...colors.entries()].sort((a, b) => b[1] - a[1])
  const groups = []
  for (const [hex, w] of sorted) {
    const g = groups.find(x => dist(x.hex, hex) < 48)
    if (g) g.weight += w
    else groups.push({ hex, weight: w })
  }
  return groups.sort((a, b) => b.weight - a.weight).slice(0, limit).map(g => g.hex)
}

/** Google Fonts families named in a fonts.googleapis.com stylesheet URL. */
export function googleFamilies(href) {
  try {
    const u = new URL(href)
    if (!/fonts\.googleapis\.com$/i.test(u.hostname)) return []
    return u.searchParams.getAll('family').flatMap(f => f.split('|')).map(f => f.split(':')[0].replace(/\+/g, ' ').trim()).filter(Boolean)
  } catch { return [] }
}

// ── Style detection (booking page look) ─────────────────────────────────────

export function emptySignals() {
  return { pill: 0, rounded: 0, square: 0, black: 0, outline: 0, brand: 0, glow: 0, serifHeading: 0, headingFonts: new Map(), bgs: [] }
}

function radiusKind(value) {
  const v = String(value).trim().toLowerCase()
  if (/infinity|9999|50%|100%/.test(v)) return 'pill'
  const px = parseFloat(v) * (/rem|em/.test(v) ? 16 : 1)
  if (Number.isNaN(px)) return null
  return px >= 24 ? 'pill' : px <= 4 ? 'square' : 'rounded'
}

function buttonColorKind(value, hasBorder) {
  const v = String(value).trim().toLowerCase()
  if (/^(transparent|none|inherit|initial)/.test(v)) return hasBorder ? 'outline' : null
  const rgb = parseCssColor(v.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/)?.[0] ?? v) ?? (/\bblack\b/.test(v) ? [0, 0, 0] : /\bwhite\b/.test(v) ? [255, 255, 255] : null)
  if (!rgb) return null
  const { s, l } = satLight(rgb)
  if (l < 0.18) return 'black'
  if (l > 0.94) return hasBorder ? 'outline' : null
  return s >= 0.18 ? 'brand' : 'black'
}

const BUTTON_SEL = /button|\bbtn|\.cta\b|book-?now|\[type=["']?submit/i
const HEADING_SEL = /(^|[\s,>])h[12]\b|heading|\btitle|display|hero/i
const PAGE_SEL = /^\s*(html|body|:root)(\s*,\s*(html|body|:root))*\s*$/i

/** Button shapes/colours, heading fonts, page background and glow hints from CSS rules. */
export function scanCssRules(css, sig) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, '')
  sig.glow += (text.match(/radial-gradient\(/gi) ?? []).length
  sig.glow += (text.match(/filter\s*:\s*blur\(\s*(?:[3-9]\d|\d{3,})px/gi) ?? []).length
  const ruleRe = /([^{}@;]+)\{([^{}]*)\}/g
  let m
  while ((m = ruleRe.exec(text))) {
    const sel = m[1].trim()
    const body = m[2]
    const decl = name => body.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i'))?.[1]
    if (BUTTON_SEL.test(sel)) {
      const rad = decl('border-radius')
      const rk = rad && radiusKind(rad)
      if (rk) sig[rk] += 3
      const bg = decl('background-color') ?? decl('background')
      const ck = bg && buttonColorKind(bg, /border\s*:\s*[^;]*\d/i.test(body))
      if (ck) sig[ck] += 3
    }
    if (HEADING_SEL.test(sel)) {
      const fam = decl('font-family')
      const name = fam && cleanFontName(fam.split(',')[0])
      if (name) sig.headingFonts.set(name, (sig.headingFonts.get(name) ?? 0) + 1)
    }
    if (PAGE_SEL.test(sel)) {
      const bg = decl('background-color') ?? decl('background')
      if (bg) sig.bgs.push(bg)
      for (const v of body.matchAll(/--(?:color-)?(?:background|bg|page-bg|surface|base)\s*:\s*([^;]+)/gi)) sig.bgs.push(v[1])
    }
  }
}

/** The same hints from HTML classes (Tailwind-style sites) and inline styles. */
export function scanHtml(html, sig) {
  for (const tag of html.match(/<(?:a|button)\b[^>]*>/gi) ?? []) {
    const cls = ` ${attr(tag, 'class')} `
    const style = attr(tag, 'style')
    const isButton = /<button/i.test(tag) || /\b(px-\d|py-\d|btn|button)/.test(cls)
    if (!isButton) continue
    if (/\srounded-full\s/.test(cls)) sig.pill += 2
    else if (/\srounded-(none|sm)\s|\srounded\s/.test(cls)) sig.square += 1
    else if (/\srounded-(md|lg|xl|2xl)\s/.test(cls)) sig.rounded += 1
    else if (/\srounded-3xl\s/.test(cls)) sig.pill += 1
    const rad = style.match(/border-radius\s*:\s*([^;]+)/i)?.[1]
    if (rad) { const k = radiusKind(rad); if (k) sig[k] += 2 }
    if (/\sbg-(black|(neutral|gray|zinc|stone|slate)-9\d0|foreground|ink|dark)\s/.test(cls)) sig.black += 2
    else if (/\sborder(-\d)?\s/.test(cls) && /\sbg-(transparent|white|background)\s|^(?!.*\sbg-)/.test(cls)) sig.outline += 1
    else if (/\sbg-(primary|brand|accent|[a-z]+-[5-7]00)\s/.test(cls)) sig.brand += 1
  }
  for (const tag of html.match(/<h[12]\b[^>]*>/gi) ?? []) {
    if (/\bfont-(serif|display|heading)\b/.test(attr(tag, 'class'))) sig.serifHeading += 1
  }
  sig.glow += (html.match(/\bblur-(2xl|3xl|\[\d{2,}px\])|radial-gradient/g) ?? []).length
}

/** Pick the closest ready-made booking page look from what the site shows. */
export function detectStyle(sig, fontNames, colorsRanked) {
  // Heading font: what headings use, else a serif next to a sans on the site
  let headingName = [...sig.headingFonts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  if (!headingName) {
    const kinds = fontNames.map(n => ({ n, f: fontById(matchFont(n, { heading: true })?.id) }))
    const serif = kinds.find(k => k.f?.kind === 'serif')
    if (serif && (kinds.some(k => k.f && k.f.kind !== 'serif') || sig.serifHeading)) headingName = serif.n
  }
  const heading = headingName ? matchFont(headingName, { heading: true }) : null
  const serifHeading = fontById(heading?.id)?.kind === 'serif'

  const pick = (keys, fallback) => {
    const best = keys.reduce((a, k) => (sig[k] > sig[a] ? k : a), keys[0])
    return sig[best] > 0 ? best : fallback
  }
  const shape = pick(['pill', 'rounded', 'square'], 'rounded')
  const button = pick(['black', 'outline', 'brand'], 'brand')

  let bg = ''
  for (const v of sig.bgs) {
    const rgb = parseCssColor(v.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/i)?.[0] ?? v)
    if (!rgb) continue
    const { l } = satLight(rgb)
    if (l > 0.9) { bg = rgbToHex(rgb); break }
  }
  const offWhite = bg && bg !== '#ffffff'

  // Glow colours: the site's soft pastels
  const pastels = colorsRanked.filter(hex => { const { s, l } = satLight(parseCssColor(hex)); return l >= 0.7 && s >= 0.3 })
  const glowy = sig.glow >= 2 || pastels.length >= 2
  const strong = colorsRanked.filter(hex => { const { l } = satLight(parseCssColor(hex)); return l < 0.7 })

  const score = {
    classic: 1,
    editorial: (serifHeading ? 2 : 0) + (button === 'black' ? 1 : 0) + (shape === 'pill' ? 1 : 0) + (glowy ? 1 : 0) + (offWhite ? 1 : 0),
    elegant: (serifHeading ? 2 : 0) + (shape !== 'pill' ? 1 : 0) + (!glowy ? 1 : 0) + (offWhite ? 0.5 : 0),
    pastel: (shape === 'pill' ? 1.5 : shape === 'rounded' ? 0.5 : 0) + (sig.glow >= 2 ? 1.5 : 0) + (pastels.length >= 2 ? 0.5 : 0) + (!serifHeading ? 0.5 : 0),
    bold: (!serifHeading ? 1.5 : 0) + (button === 'black' ? 1 : 0) + (shape === 'square' ? 1 : 0) + (!glowy ? 0.5 : 0),
  }
  const preset = Object.entries(score).sort((a, b) => b[1] - a[1])[0][0]
  return {
    preset,
    headingFont: heading?.id ?? '',
    button, shape,
    bg: offWhite ? bg : '',
    glow: glowy ? pastels.slice(0, 3) : [],
    accent: strong[1] ?? '',
  }
}

/** Everything we can learn from the page's HTML alone (no extra fetches). */
export function parsePage(html, pageUrl) {
  const abs = href => { try { const u = new URL(href, pageUrl); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null } }
  const head = html.slice(0, 400_000)

  const titleTag = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ')
  const siteName = metaContent(head, ['og:site_name', 'application-name']) || titleTag.split(/\s[|–—-]\s/)[0] || titleTag
  const description = metaContent(head, ['og:description', 'description', 'twitter:description'])
  const themeColor = normalizeHex(metaContent(head, ['theme-color', 'msapplication-tilecolor']))

  // Logo candidates, best first: <img> that says "logo", then share image, then app icons
  const logos = []
  const addLogo = u => { const a = u && abs(u); if (a && !logos.includes(a) && !/^data:/i.test(u)) logos.push(a) }
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (/logo/i.test(`${attr(tag, 'class')} ${attr(tag, 'id')} ${attr(tag, 'alt')} ${attr(tag, 'src')}`)) {
      addLogo(attr(tag, 'src') || attr(tag, 'data-src') || attr(tag, 'srcset').split(/\s+/)[0])
    }
    if (logos.length >= 3) break
  }
  addLogo(metaContent(head, ['og:image', 'twitter:image']))
  const links = head.match(/<link\b[^>]*>/gi) ?? []
  for (const tag of links) if (/apple-touch-icon/i.test(attr(tag, 'rel'))) addLogo(attr(tag, 'href'))
  for (const tag of links) if (/(^|\s)icon(\s|$)/i.test(attr(tag, 'rel')) && /\.png|\.svg|\.webp/i.test(attr(tag, 'href'))) addLogo(attr(tag, 'href'))

  // Stylesheets (to fetch) + Google Fonts named directly
  const stylesheets = []
  const googleFonts = []
  for (const tag of links) {
    if (!/stylesheet/i.test(attr(tag, 'rel'))) continue
    const href = abs(attr(tag, 'href'))
    if (!href) continue
    const gf = googleFamilies(href)
    if (gf.length) googleFonts.push(...gf)
    else if (!/fonts\.googleapis|use\.typekit|fontawesome|cdnjs|jsdelivr|unpkg/i.test(href)) stylesheets.push(href)
  }
  for (const m of html.matchAll(/@import\s+url\(\s*["']?([^"')]+)/gi)) googleFonts.push(...googleFamilies(abs(m[1]) ?? ''))

  const inlineCss = [
    ...[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]),
    ...[...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map(m => `x{${decode(m[1])}}`),
  ].join('\n').slice(0, 800_000)

  const signals = emptySignals()
  scanHtml(html.slice(0, 1_500_000), signals)

  return {
    siteName: siteName.slice(0, 80), description: description.slice(0, 400), themeColor,
    logos: logos.slice(0, 5), stylesheets: stylesheets.slice(0, 5), googleFonts: [...new Set(googleFonts)], inlineCss, signals,
  }
}

/** Final suggestions from the page + its stylesheets. */
export function buildSuggestions(page, cssTexts) {
  const colors = new Map()
  const fonts = new Map()
  tallyCss(page.inlineCss, colors, fonts)
  for (const css of cssTexts) tallyCss(css, colors, fonts)
  if (page.themeColor) {
    const rgb = parseCssColor(page.themeColor)
    const { s, l } = satLight(rgb)
    if (s >= 0.18 && l <= 0.93 && l >= 0.1) colors.set(page.themeColor, (colors.get(page.themeColor) ?? 0) + 1000)
  }
  for (const f of page.googleFonts) fonts.set(f, (fonts.get(f) ?? 0) + 50)

  const sig = page.signals ?? emptySignals()
  scanCssRules(page.inlineCss, sig)
  for (const css of cssTexts) scanCssRules(css, sig)

  const allFonts = [...fonts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
  const ranked = rankColors(colors, 10)
  const style = detectStyle(sig, allFonts.slice(0, 6), ranked)
  // Body font = the most used font that isn't the heading font
  const headingFamily = fontById(style.headingFont)?.family?.toLowerCase()
  const fontNames = allFonts.filter(n => n.toLowerCase() !== headingFamily).slice(0, 3)
  return {
    colors: ranked.slice(0, 6),
    style,
    fonts: fontNames.map(name => ({ name, ...matchFont(name) })),
    logos: page.logos,
    siteName: page.siteName,
    description: page.description,
  }
}

// ── Handler ─────────────────────────────────────────────────────────────────

async function verifyOwner(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return false
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return false
  const { data: profile } = await admin.from('user_profiles').select('role').eq('id', user.id).single()
  return profile?.role === 'owner'
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']

export function createSiteLookHandler(getAdmin) {
  return async function siteLookHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    if (!(await verifyOwner(req, getAdmin()).catch(() => false))) return res.status(403).json({ error: 'Owner login required.' })

    let body = req.body ?? {}
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }

    try {
      if (body.action === 'scan') {
        let raw = String(body.url ?? '').trim().slice(0, 500)
        if (raw && !/^https?:\/\//i.test(raw)) raw = `https://${raw}`
        const page = await safeFetch(raw, { maxBytes: PAGE_MAX, accept: 'text/html,application/xhtml+xml', truncate: true })
        if (!/html|xml|text\/plain/.test(page.type) && page.type) throw new LookError('That address isn\'t a web page.')
        const parsed = parsePage(page.body.toString('utf8'), page.url)
        const css = await Promise.all(parsed.stylesheets.map(href =>
          safeFetch(href, { maxBytes: CSS_MAX, accept: 'text/css,*/*;q=0.1', truncate: true }).then(r => r.body.toString('utf8')).catch(() => '')))
        return res.status(200).json({ url: page.url, ...buildSuggestions(parsed, css) })
      }

      if (body.action === 'image') {
        const img = await safeFetch(String(body.url ?? '').slice(0, 2000), { maxBytes: IMAGE_MAX, accept: 'image/*' })
        const type = img.type.split(';')[0].trim()
        if (!IMAGE_TYPES.includes(type)) throw new LookError('That logo is in a format we can\'t copy. Save it and upload it yourself.')
        return res.status(200).json({ type, data: img.body.toString('base64') })
      }

      return res.status(400).json({ error: 'Unknown action.' })
    } catch (err) {
      const msg = err instanceof LookError ? err.message : 'Couldn\'t read that website.'
      return res.status(422).json({ error: msg })
    }
  }
}
