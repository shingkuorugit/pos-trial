import { formatMinutes, utcToSalon } from './schedule.mjs'
// Calendar-specific helpers (pure).

export const STATUS_ORDER = ['pending', 'booked', 'arrived', 'started', 'completed', 'no_show', 'cancelled']

// Block colours on the calendar, by appointment status.
export const STATUS_STYLE = {
  pending:   { bg: '#fef3c7', border: '#f59e0b', text: '#78350f', dot: 'bg-amber-500' },
  booked:    { bg: '#dbeafe', border: '#3b82f6', text: '#1e3a8a', dot: 'bg-blue-500' },
  arrived:   { bg: '#fce7f3', border: '#ec4899', text: '#831843', dot: 'bg-pink-500' },
  started:   { bg: '#dcfce7', border: '#22c55e', text: '#14532d', dot: 'bg-green-500' },
  completed: { bg: '#f3f4f6', border: '#9ca3af', text: '#374151', dot: 'bg-gray-400' },
  no_show:   { bg: '#fee2e2', border: '#ef4444', text: '#7f1d1d', dot: 'bg-red-500' },
  cancelled: { bg: '#f9fafb', border: '#d1d5db', text: '#6b7280', dot: 'bg-gray-300' },
}

export const BLOCK_STYLE = { bg: '#e5e7eb', border: '#9ca3af', text: '#374151' }

/**
 * Side-by-side layout for overlapping events in one column.
 * events: [{ key, start, end }] (minutes). Returns Map key → { lane, lanes }.
 */
export function layoutLanes(events) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end)
  const result = new Map()
  let cluster = []
  let clusterEnd = -Infinity
  let laneEnds = []

  function flush() {
    const lanes = laneEnds.length || 1
    cluster.forEach(e => result.set(e.key, { lane: e.lane, lanes }))
    cluster = []
    laneEnds = []
  }

  for (const ev of sorted) {
    if (ev.start >= clusterEnd) { flush(); clusterEnd = -Infinity }
    let lane = laneEnds.findIndex(end => end <= ev.start)
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(ev.end) } else laneEnds[lane] = ev.end
    cluster.push({ ...ev, lane })
    clusterEnd = Math.max(clusterEnd, ev.end)
  }
  flush()
  return result
}

export function snap(minutes, step = 15) {
  return Math.round(minutes / step) * step
}

export function apptTotal(items) {
  return items.reduce((s, it) => s + (parseFloat(it.price) || 0), 0)
}

/** Guest display name for an item. */
export function guestLabel(appt, item) {
  if (!item || item.guest_index === 0) return appt.customer_name
  return item.guest_name || `${appt.customer_name} · Guest ${item.guest_index + 1}`
}

/** Tell the nav badge to refresh its count right away. */
export function notifyBookingAlertsChanged() {
  window.dispatchEvent(new Event('booking-alerts-changed'))
}

// $0 in the catalog = custom amount, priced by staff at checkout → show "TBD".
/** Custom-price service with no price entered yet ("TBD"). */
export function isPriceTbd(item) {
  return !(parseFloat(item?.price) > 0)
}

/** Services still waiting for a price, on appointments not yet checked out. */
export function needsPrice(appt, item) {
  return !['completed', 'cancelled', 'no_show'].includes(appt.status) && isPriceTbd(item)
}

/** "10 – 10:30am", "11:30am – 12:15pm" — short time range for calendar blocks. */
export function formatRange(startMin, endMin) {
  const a = formatMinutes(startMin)
  const b = formatMinutes(endMin)
  const sa = a.slice(-2), sb = b.slice(-2)
  return sa === sb ? `${a.slice(0, -2)} – ${b}` : `${a} – ${b}`
}

export function priceLabel(price, fmt) {
  return parseFloat(price) > 0 ? fmt(price) : 'TBD'
}

export function totalLabel(items, fmt) {
  const total = apptTotal(items)
  const tbd = items.some(it => !(parseFloat(it.price) > 0))
  if (!tbd) return fmt(total)
  return total > 0 ? `${fmt(total)} + TBD` : 'TBD'
}

// ── Appointment colours ─────────────────────────────────────────────────────
// Every appointment gets one pastel background shared by all its services and
// guests. Status is shown by the left strip + icons, not the background.
export const APPT_COLORS = ['#bfdbfe', '#fbcfe8', '#bbf7d0', '#fde68a', '#ddd6fe', '#99f6e4', '#fed7aa', '#d9f99d']

function hashIndex(id) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h % APPT_COLORS.length
}

/**
 * Map appointmentId → colour. Stable per appointment (hash of its id), but if
 * that colour is already used by another appointment overlapping in time OR
 * touching it (back to back, e.g. two walk-ins on the same tech), the next free
 * colour is taken so neighbours never look like one booking.
 */
export const COLOR_NEIGHBOUR_GAP_MS = 15 * 60000
export function assignApptColors(appointments) {
  const spans = appointments
    .filter(a => a.items?.length)
    .map(a => ({
      id: a.id,
      start: Math.min(...a.items.map(it => Date.parse(it.start_at))),
      end: Math.max(...a.items.map(it => Date.parse(it.end_at))),
    }))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
  const out = new Map()
  const placed = []
  for (const s of spans) {
    const taken = new Set(placed.filter(p => p.start < s.end + COLOR_NEIGHBOUR_GAP_MS && s.start < p.end + COLOR_NEIGHBOUR_GAP_MS).map(p => p.color))
    const base = hashIndex(s.id)
    let color = APPT_COLORS[base]
    for (let k = 0; k < APPT_COLORS.length; k++) {
      const c = APPT_COLORS[(base + k) % APPT_COLORS.length]
      if (!taken.has(c)) { color = c; break }
    }
    out.set(s.id, color)
    placed.push({ ...s, color })
  }
  return out
}

/** Diagonal hatch used for the cleanup strip after appointments. */
export const CLEANUP_HATCH = 'repeating-linear-gradient(135deg, rgba(100,116,139,0.35) 0 2px, transparent 2px 5px)'

/** Bookings per tech per date from getCalendarData → Map `${techId}|${date}` → [{ start, end, label }]. */
export function bookingsByTechDay(appointments) {
  const m = new Map()
  for (const a of appointments) {
    if (['cancelled', 'no_show'].includes(a.status)) continue
    for (const it of a.items) {
      const s = utcToSalon(it.start_at)
      const e = utcToSalon(it.end_at)
      const k = `${it.tech_id}|${s.date}`
      if (!m.has(k)) m.set(k, [])
      m.get(k).push({ start: s.minutes, end: e.date === s.date ? e.minutes : 1440, label: `${a.customer_name} · ${it.service_name}` })
    }
  }
  return m
}

/** Blocked times with this reason are lunch breaks (shown with a lunch icon). */
export const LUNCH_REASON = 'Lunch'
export const isLunchBlock = b => String(b?.reason ?? '').trim().toLowerCase() === LUNCH_REASON.toLowerCase()
