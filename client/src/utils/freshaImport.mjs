// ─────────────────────────────────────────────────────────────────────────────
// Fresha "Appointment list" export → data for the import wizard.
// Pure functions (no Supabase), so they can be tested on a real export.
//
// Export columns: Appt. ref., Client, Team member, Resource, Status,
// Created date, Scheduled date, Cancelled date, Category, Service,
// Duration (mins), Appt. slot, Created by, Cancelled by, Location, Net sales, …
// One row = one service. Rows booked together share Client (or "Guest of X")
// and the exact Created date.
// ─────────────────────────────────────────────────────────────────────────────
import { isoWeekday, fromMinutes } from './schedule.mjs'

const REQUIRED = ['appt. ref.', 'client', 'team member', 'status', 'scheduled date', 'service', 'appt. slot']

/** Remove emoji / decorations Fresha users add to team names ("Vina 💚" → "Vina"). */
export function cleanTechName(name) {
  return String(name ?? '')
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}️‍⃣]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Accents/case/punctuation ignored — for comparing names. */
export function normName(name) {
  return String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** "1h 25min" → 85, "30min" → 30, "2h 0min" → 120 */
export function parseDuration(v) {
  const s = String(v ?? '').toLowerCase()
  const h = s.match(/(\d+)\s*h/)
  const m = s.match(/(\d+)\s*min/)
  const total = (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0)
  if (total) return total
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

/** "11:00:00-11:30:00" → { start: 660, end: 690 } (minutes after midnight) */
export function parseSlot(v) {
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*-\s*(\d{1,2}):(\d{2})/)
  if (!m) return null
  const start = +m[1] * 60 + +m[2]
  let end = +m[3] * 60 + +m[4]
  if (end <= start) end += 24 * 60
  return { start, end }
}

/**
 * Sheet date cell → salon-local 'YYYY-MM-DD'. Accepts an Excel serial number
 * (wall-clock time, read without cellDates so the browser's time zone can't
 * shift it), 'YYYY-MM-DD…' text, or day/month/year text.
 */
export function sheetDate(v) {
  if (v === '' || v == null) return null
  if (typeof v === 'number' && Number.isFinite(v)) {
    const days = Math.floor(v + 0.5 / 86400) // half a second guards against 23:59:59.999 rounding
    const d = new Date(Date.UTC(1899, 11, 30) + days * 86400000)
    return d.toISOString().slice(0, 10)
  }
  if (v instanceof Date && !isNaN(v)) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})\b/)
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]
    if (+m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return null
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return null
}

function money(v) {
  const n = Number(String(v ?? '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/**
 * rows = sheet as arrays (XLSX sheet_to_json header:1). Returns parsed service
 * rows plus what was skipped. Throws if this isn't a Fresha appointment list.
 */
export function parseFreshaRows(rows, fileLabel = '') {
  const norm = h => String(h ?? '').trim().toLowerCase()
  const headerIdx = rows.findIndex(r => {
    const h = r.map(norm)
    return REQUIRED.every(k => h.includes(k))
  })
  if (headerIdx === -1) {
    throw new Error(`${fileLabel ? fileLabel + ': ' : ''}this isn't a Fresha "Appointment list" export (missing columns like "Appt. ref.", "Team member", "Appt. slot").`)
  }
  const headers = rows[headerIdx].map(norm)
  const col = k => headers.indexOf(k)
  const get = (r, k) => (col(k) === -1 ? '' : r[col(k)])
  const text = (r, k) => String(get(r, k) ?? '').replace(/\s+/g, ' ').trim()

  const out = []
  const skipped = { cancelled: 0, noShow: 0, invalid: [] }
  rows.slice(headerIdx + 1).forEach((r, i) => {
    if (!r.some(c => String(c ?? '').trim() !== '')) return
    const line = headerIdx + i + 2
    const status = text(r, 'status').toLowerCase()
    if (status.startsWith('cancel')) { skipped.cancelled++; return }
    if (status.replace(/[^a-z]/g, '') === 'noshow') { skipped.noShow++; return }

    const ref = text(r, 'appt. ref.')
    const client = text(r, 'client')
    const techRaw = text(r, 'team member')
    const service = text(r, 'service')
    const date = sheetDate(get(r, 'scheduled date'))
    const slot = parseSlot(get(r, 'appt. slot'))
    const problem = !ref ? 'no Appt. ref.' : !techRaw ? 'no team member' : !service ? 'no service'
      : !date ? 'unreadable Scheduled date' : !slot ? 'unreadable Appt. slot' : null
    if (problem) { skipped.invalid.push(`${fileLabel ? fileLabel + ' ' : ''}row ${line}: ${problem}`); return }

    const guest = client.match(/^guest (?:\d+ )?of (.+)$/i)
    const createdRaw = get(r, 'created date')
    out.push({
      ref,
      client: guest ? guest[1].trim() : (client || 'Walk-In'),
      isGuest: !!guest,
      guestLabel: guest ? client : null,
      techRaw,
      tech: cleanTechName(techRaw) || techRaw,
      resource: /^no resource$/i.test(text(r, 'resource')) ? '' : text(r, 'resource'),
      category: text(r, 'category') || 'Other',
      service,
      date,
      start: slot.start,
      end: slot.end,
      duration: parseDuration(get(r, 'duration (mins)')) ?? (slot.end - slot.start),
      price: money(get(r, 'net sales')),
      online: /^online$/i.test(text(r, 'created by')),
      // Rows of one booking are saved a few ms apart ("…:37.000" / "…:37.999"),
      // so compare the created time to the minute.
      createdKey: typeof createdRaw === 'number'
        ? String(Math.round(createdRaw * 1440))
        : String(createdRaw ?? '').trim().replace(/(\d{1,2}:\d{2})(:\d{2}(\.\d+)?)?/, '$1'),
    })
  })
  return { rows: out, skipped }
}

/** Same Fresha booking → same key (client + created moment + day). */
function bookingKey(r) {
  return `${normName(r.client)}|${r.createdKey}|${r.date}`
}

/**
 * Merge service rows into appointments. The person who booked is guest 0;
 * "Guest of X" rows become guests 1, 2… — a new guest whenever the times
 * overlap (one person can't be in two chairs at once).
 */
export function groupAppointments(rows) {
  const groups = new Map()
  for (const r of rows) {
    const k = bookingKey(r)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r)
  }
  const appts = []
  for (const list of groups.values()) {
    list.sort((a, b) => a.start - b.start || a.ref.localeCompare(b.ref))
    const people = [] // { isGuest, busy: [[s,e]], label }
    const items = []
    for (const r of list) {
      const free = p => p.isGuest === r.isGuest && p.busy.every(([s, e]) => r.end <= s || r.start >= e)
      let idx = people.findIndex(free)
      // The booker's own rows that overlap become extra guests too.
      if (idx === -1) { people.push({ isGuest: r.isGuest || people.some(p => !p.isGuest), busy: [], label: r.guestLabel }); idx = people.length - 1 }
      people[idx].busy.push([r.start, r.end])
      items.push({ ...r, person: idx })
    }
    // guest_index: booker first, then guests in order of appearance
    const order = people.map((p, i) => i).sort((a, b) => Number(people[a].isGuest) - Number(people[b].isGuest) || a - b)
    const indexOf = new Map(order.map((p, i) => [p, i]))
    const guestCount = new Map()
    const first = list[0]
    appts.push({
      key: bookingKey(first),
      client: first.client,
      date: first.date,
      online: list.some(r => r.online),
      refs: list.map(r => r.ref),
      items: items.map(it => {
        const gi = indexOf.get(it.person)
        let guestName = null
        if (gi > 0) {
          if (!guestCount.has(it.person)) guestCount.set(it.person, guestCount.size + 1)
          guestName = `Guest ${guestCount.get(it.person)} of ${first.client}`
        }
        return { ...it, guestIndex: gi, guestName }
      }),
    })
  }
  return appts.sort((a, b) => a.date.localeCompare(b.date) || a.items[0].start - b.items[0].start)
}

/** Each service with every price/duration combination seen, most used first. */
export function serviceVariants(rows) {
  const map = new Map()
  for (const r of rows) {
    const key = normName(r.service)
    if (!map.has(key)) map.set(key, { key, name: r.service, category: r.category, variants: new Map(), count: 0 })
    const s = map.get(key)
    s.count++
    const vk = `${r.price}|${r.duration}`
    const v = s.variants.get(vk) ?? { price: r.price, duration: r.duration, count: 0 }
    v.count++
    s.variants.set(vk, v)
  }
  return [...map.values()].map(s => ({
    ...s,
    variants: [...s.variants.values()].sort((a, b) => b.count - a.count || b.price - a.price || b.duration - a.duration),
  })).sort((a, b) => b.variants.length - a.variants.length || a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
}

/** Per tech (cleaned name) → per weekday (1–7) → earliest start / latest end, as 'HH:MM'. */
export function weeklyHours(rows) {
  const out = {}
  for (const r of rows) {
    const day = isoWeekday(r.date)
    const t = (out[r.tech] ??= {})
    const d = (t[day] ??= { start: r.start, end: r.end, dates: new Set() })
    d.start = Math.min(d.start, r.start)
    d.end = Math.max(d.end, Math.min(r.end, 24 * 60 - 1))
    d.dates.add(r.date)
  }
  for (const t of Object.values(out)) {
    for (const [day, d] of Object.entries(t)) {
      t[day] = { start: fromMinutes(d.start), end: fromMinutes(d.end), days: d.dates.size }
    }
  }
  return out
}

/** Same tech booked twice at once → [{ tech, date, a, b }]. */
export function findOverlaps(rows) {
  const by = new Map()
  for (const r of rows) {
    const k = `${r.tech}|${r.date}`
    if (!by.has(k)) by.set(k, [])
    by.get(k).push(r)
  }
  const out = []
  for (const list of by.values()) {
    list.sort((a, b) => a.start - b.start)
    for (let i = 1; i < list.length; i++) {
      for (let j = 0; j < i; j++) {
        if (list[i].start < list[j].end) out.push({ tech: list[i].tech, date: list[i].date, a: list[j], b: list[i] })
      }
    }
  }
  return out
}

/** Largest booking interval (from the app's options) that fits every start time. */
export function suggestInterval(rows, options = [5, 10, 15, 20, 30, 60]) {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a)
  const g = rows.reduce((acc, r) => gcd(acc, r.start % 60), 60) || 60
  return [...options].reverse().find(o => g % o === 0) ?? options[0]
}

/**
 * Station suggestion: a resource named after the tech ("Nail Table 2 - Irene"),
 * otherwise the nail table they used most. Returns { station, fromName }.
 */
export function suggestStation(rows, tech) {
  const first = normName(tech).split(' ')[0]
  const mine = rows.filter(r => r.tech === tech && r.resource)
  const named = [...new Set(rows.map(r => r.resource).filter(Boolean))]
    .find(res => { const m = res.match(/-\s*(.+)$/); return m && first && normName(m[1]).split(' ')[0] === first })
  if (named) return { station: named, fromName: true }
  const counts = new Map()
  // Skip tables named after someone else ("Nail Table 2 - Irene" isn't Amy's).
  for (const r of mine) if (/table/i.test(r.resource) && !/-\s*\S/.test(r.resource)) counts.set(r.resource, (counts.get(r.resource) ?? 0) + 1)
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  return { station: best ? best[0] : '', fromName: false }
}
