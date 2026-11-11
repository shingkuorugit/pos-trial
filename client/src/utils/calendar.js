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
export function priceLabel(price, fmt) {
  return parseFloat(price) > 0 ? fmt(price) : 'TBD'
}

export function totalLabel(items, fmt) {
  const total = apptTotal(items)
  const tbd = items.some(it => !(parseFloat(it.price) > 0))
  if (!tbd) return fmt(total)
  return total > 0 ? `${fmt(total)} + TBD` : 'TBD'
}
