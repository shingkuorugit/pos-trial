import test from 'node:test'
import assert from 'node:assert/strict'
import { planTech, makeRng, demoStatus, demoPayment, demoPhone, demoDays, DEMO_NAMES } from './demoFill.mjs'

const services = [
  { id: 'a', name: 'Gel Manicure', price: 45, duration: 45 },
  { id: 'b', name: 'Pedicure', price: 55, duration: 60 },
  { id: 'c', name: 'Polish Change', price: 20, duration: 30 },
]
const shifts = [{ start: 600, end: 1140 }] // 10:00-19:00 = 540 min
const used = list => list.reduce((s, b) => s + (b.end - b.start), 0)

test('fills close to the target share, inside the shift, never overlapping', () => {
  for (const fill of [0.5, 0.8]) {
    for (let seed = 1; seed <= 20; seed++) {
      const out = planTech({ shifts, services, fill, rng: makeRng(seed) })
      const pct = used(out) / 540
      assert.ok(pct >= fill - 0.1 && pct <= fill + 0.06, `fill ${fill} seed ${seed}: got ${pct.toFixed(2)}`)
      for (const b of out) assert.ok(b.start >= 600 && b.end <= 1140 && b.start % 15 === 0)
      for (let i = 1; i < out.length; i++) assert.ok(out[i].start >= out[i - 1].end, 'overlap')
    }
  }
})

test('counts what is already booked and books around it', () => {
  const busy = [{ start: 600, end: 840 }] // 4h already taken
  const out = planTech({ shifts, busy, services, fill: 0.8, rng: makeRng(7) })
  for (const b of out) assert.ok(b.start >= 840, 'booked over an existing appointment')
  assert.ok(used(out) + 240 <= 0.8 * 540 + 20)
  // Already full enough: nothing added
  assert.deepEqual(planTech({ shifts, busy: [{ start: 600, end: 1100 }], services, fill: 0.8, rng: makeRng(1) }), [])
})

test('no shifts or no services = nothing', () => {
  assert.deepEqual(planTech({ shifts: [], services, fill: 0.8, rng: makeRng(1) }), [])
  assert.deepEqual(planTech({ shifts, services: [], fill: 0.8, rng: makeRng(1) }), [])
})

test('status from the time of day', () => {
  assert.equal(demoStatus({ date: '2026-12-09', start: 900, end: 960 }, '2026-12-10', 600), 'completed')
  assert.equal(demoStatus({ date: '2026-12-11', start: 600, end: 660 }, '2026-12-10', 900), 'booked')
  assert.equal(demoStatus({ date: '2026-12-10', start: 600, end: 660 }, '2026-12-10', 700), 'completed')
  assert.equal(demoStatus({ date: '2026-12-10', start: 690, end: 750 }, '2026-12-10', 700), 'started')
  assert.equal(demoStatus({ date: '2026-12-10', start: 720, end: 780 }, '2026-12-10', 700), 'booked')
})

test('payments and fake contact details', () => {
  const rng = makeRng(3)
  for (let i = 0; i < 50; i++) {
    const p = demoPayment(rng, 50)
    assert.ok(['cash', 'credit', 'debit'].includes(p.method))
    assert.ok(p.tip === 0 || (p.tip >= 5 && p.tip <= 10))
  }
  assert.equal(demoPhone(7), '1 416-555-0107')
  assert.equal(new Set(DEMO_NAMES).size, DEMO_NAMES.length)
})

test('days: a month back, then yesterday 80 / today 50 / tomorrow 80 / day after 50', () => {
  const days = demoDays(makeRng(2), 30)
  assert.equal(days.length, 33)
  assert.equal(days[0].offset, -30)
  assert.deepEqual(days.slice(-4), [{ offset: -1, fill: 0.8 }, { offset: 0, fill: 0.5 }, { offset: 1, fill: 0.8 }, { offset: 2, fill: 0.5 }])
  for (const d of days.slice(0, -4)) assert.ok(d.fill >= 0.6 && d.fill <= 0.9)
  assert.equal(DEMO_NAMES.length, 80)
})
