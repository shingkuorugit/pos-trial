import test from 'node:test'
import assert from 'node:assert/strict'
import { nextSlots, slotVerdict } from './nextBooking.mjs'

const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 8, h, m)).toISOString()
const ms = (h, m = 0) => Date.parse(at(h, m))
const item = (tech, s, e, status = 'booked', extra = {}) => ({ tech_id: tech, start_at: at(...s), end_at: at(...e), appointment: { status, slip_id: null, ...extra } })

test('next slot: earliest future booking per tech; past, running, cancelled and paid ones ignored', () => {
  const now = ms(13, 50)
  const m = nextSlots({ nowMs: now, items: [
    item('A', [14, 0], [14, 30]), item('A', [16, 0], [17, 0]),
    item('B', [13, 0], [14, 0]),                       // already running: not "next"
    item('B', [14, 30], [15, 30], 'cancelled'),        // cancelled
    item('B', [15, 0], [16, 0], 'completed'),
    item('B', [17, 0], [18, 0], 'booked', { slip_id: 's1' }),
    item('C', [15, 0], [16, 0], 'pending'),
  ] })
  assert.equal(m.get('A').startMs, ms(14, 0))
  assert.equal(m.has('B'), false)
  assert.equal(m.get('C').startMs, ms(15, 0))
})

test('blocked time counts as the next slot too', () => {
  const m = nextSlots({ nowMs: ms(13), items: [], blocks: [{ tech_id: 'A', start_at: at(14), end_at: at(14, 30) }] })
  assert.deepEqual([m.get('A').kind, m.get('A').endMs], ['blocked', ms(14, 30)])
})

test('verdict: red when the next booking starts before the service would finish, green when it fits', () => {
  const now = ms(13, 50), len = 60
  const v = s => slotVerdict(s, { fromMs: now, lenMin: len })
  assert.equal(v({ startMs: ms(14, 0) }), 'tight')   // A 2:00
  assert.equal(v({ startMs: ms(14, 30) }), 'tight')  // B 2:30
  assert.equal(v({ startMs: ms(15, 0) }), 'ok')      // C 3:00
  assert.equal(v({ startMs: ms(16, 30) }), 'ok')     // D 4:30
  assert.equal(v(undefined), 'free')
})

test('verdict: cleanup time counts, and a tech busy until later starts from then', () => {
  assert.equal(slotVerdict({ startMs: ms(14, 50) }, { fromMs: ms(13, 50), lenMin: 60, cleanupMin: 5 }), 'tight')
  assert.equal(slotVerdict({ startMs: ms(15, 0) }, { fromMs: ms(14, 0), lenMin: 60 }), 'ok')    // free again 2:00, done 3:00
  assert.equal(slotVerdict({ startMs: ms(15, 0) }, { fromMs: ms(14, 15), lenMin: 60 }), 'tight') // free again 2:15, done 3:15
})
