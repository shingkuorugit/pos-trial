// Each tech's NEXT booking today and whether the service being added fits before it — pure.
// Shown on the checkout's "Who is doing the service?" list: red = their next booking starts before
// this service would finish (it would clash or run into it), green = it fits (or nothing else today).

const LIVE = new Set(['booked', 'pending', 'arrived']) // not started yet, not cancelled/no-show/completed

/**
 * The first booking or blocked time that starts after `nowMs` for each tech.
 * `items` = appointment_items rows (with .appointment { status, slip_id }), `blocks` = blocked_times rows.
 * Returns Map techId → { startMs, endMs, kind: 'appointment' | 'blocked' }.
 */
export function nextSlots({ items = [], blocks = [], nowMs }) {
  const out = new Map()
  const put = (techId, startMs, endMs, kind) => {
    if (!techId || !(startMs > nowMs)) return
    const cur = out.get(techId)
    if (!cur || startMs < cur.startMs) out.set(techId, { startMs, endMs, kind })
  }
  for (const i of items) {
    const a = i.appointment
    if (a && (!LIVE.has(a.status) || a.slip_id)) continue
    put(i.tech_id, Date.parse(i.start_at), Date.parse(i.end_at), 'appointment')
  }
  for (const b of blocks) put(b.tech_id, Date.parse(b.start_at), Date.parse(b.end_at), 'blocked')
  return out
}

/**
 * 'free' = nothing else today, 'ok' = the service (plus cleanup) is done before the next booking,
 * 'tight' = the next booking starts before that. `fromMs` = when this tech could start (now, or when
 * their current customer is done).
 */
export function slotVerdict(slot, { fromMs, lenMin, cleanupMin = 0 }) {
  if (!slot) return 'free'
  return slot.startMs >= fromMs + (Math.max(0, lenMin) + Math.max(0, cleanupMin)) * 60000 ? 'ok' : 'tight'
}
