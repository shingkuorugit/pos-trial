import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDay, suggestTech, techsForWalkIn, assignAt, waitAt, lineOrder } from './availability.mjs'
import { summarizeDays } from './dayLoad.mjs'
import { tieRanks, turnMinutes, shiftMinutesBefore, suggestModeOf, checkinMap, rotationOptionsOf, ROTATION_DEFAULTS } from './waitTime.mjs'
import { salonToUtc } from './schedule.mjs'

// "Accumulated wait time Minus service time" — every example agreed with the owner.

const DATE = '2026-12-08'
const m = hhmm => { const [h, mm] = hhmm.split(':').map(Number); return h * 60 + mm }
const iso = hhmm => salonToUtc(DATE, m(hhmm)).toISOString()

/** techs: [{ id, start, end?, commission? }]; turns: { id: [[start, minutes]] }; busy: { id: [[start, end]] } */
function day({ techs, turns = {}, busy = {}, blocks = {}, mode = 'wait_time', date = DATE, checkins = {}, now = null, rotation }) {
  const list = techs.map(t => ({ id: t.id, name: t.id, commission_pct: 0.5 }))
  return buildDay({
    techs: list, date, mode, cleanup: 0,
    qualified: new Set(techs.map(t => `${t.id}:svc`)),
    shiftData: { overrides: techs.map(t => ({ tech_id: t.id, date, shifts: [{ start: t.start, end: t.end ?? '20:00' }] })) },
    busy: new Map(techs.map(t => [t.id, [
      ...(busy[t.id] ?? []).map(([s, e]) => ({ start: m(s), end: m(e), kind: 'appt' })),
      ...(blocks[t.id] ?? []).map(([s, e]) => ({ start: m(s), end: m(e), kind: 'block' })),
    ]])),
    commission: new Map(techs.map(t => [t.id, t.commission ?? 0])),
    turns: new Map(Object.entries(turns).map(([id, l]) => [id, l.map(([s, mins]) => ({ start: m(s), minutes: mins }))])),
    checkins: new Map(Object.entries(checkins).map(([id, hhmm]) => [id, m(hhmm)])),
    now: now == null ? null : m(now),
    ...(rotation ? { rotation: { ...rotationOptionsOf({}), ...rotation } } : {}),
  })
}
const pick = (d, at, len = 60) => suggestTech(d, { serviceId: 'svc', start: m(at), end: m(at) + len })

test('the salon example: A 9am (2 clients), B 11am (1 client), C 1pm — A is next, C does not catch up', () => {
  const techs = [{ id: 'A', start: '09:00', commission: 60 }, { id: 'B', start: '11:00', commission: 30 }, { id: 'C', start: '13:00' }]
  const turns = { A: [['09:30', 60], ['10:45', 60]], B: [['11:30', 60]] }
  const d = day({ techs, turns })
  assert.equal(waitAt(d, 'A', m('13:00')), 120)
  assert.equal(waitAt(d, 'B', m('13:00')), 60)
  assert.equal(waitAt(d, 'C', m('13:00')), 0)
  assert.equal(pick(d, '13:00'), 'A')
  // The default (fair share) still lets C catch up
  assert.equal(pick(day({ techs, turns, mode: 'fair_share' }), '13:00'), 'C')
})

test('arriving earlier wins when both start the same service together (A 9:00, B 9:15, both start at 9:20)', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:15' }], turns: { A: [['09:20', 45]], B: [['09:20', 45]] } })
  assert.equal(pick(d, '10:05'), 'A')
})

test('same start time, nobody has had a client: who goes first alternates day to day', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }]
  const first = pick(day({ techs }), '09:00')
  const next = pick(day({ techs, date: '2026-12-09' }), '09:00')
  assert.notEqual(first, next)
  assert.deepEqual(new Set([first, next]), new Set(['A', 'B']))
  assert.equal(tieRanks([{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], '2026-12-10').get(first), 0)
})

test('a long service costs more wait time than a short one (A 90 min at 9:00, B 30 min at 9:30 → B at 10:45)', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }], turns: { A: [['09:00', 90]], B: [['09:30', 30]] } })
  assert.equal(waitAt(d, 'A', m('10:45')), 15)
  assert.equal(waitAt(d, 'B', m('10:45')), 75)
  assert.equal(pick(d, '10:45'), 'B')
})

test('a client who asked for the tech costs only half the service time', () => {
  assert.equal(turnMinutes(60, true), 30)
  assert.equal(turnMinutes(60, false), 60)
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }], turns: { A: [['09:00', turnMinutes(60, true)]], B: [['09:00', 60]] } })
  assert.equal(pick(d, '10:00'), 'A')
})

test('an upcoming booking does not cost time until it starts, but a tech who cannot fit the service is skipped', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }]
  const turns = { A: [['10:00', 60], ['15:00', 60]], B: [['09:00', 120]] }
  const d = day({ techs, turns, busy: { A: [['15:00', '16:00']] } })
  assert.equal(waitAt(d, 'A', m('14:30')), 330 - 60)   // the 3:00 booking isn't counted yet
  assert.equal(pick(d, '14:30', 30), 'A')               // a 30-min service fits before 3:00
  assert.equal(pick(d, '14:30', 60), 'B')               // a 60-min one doesn't → skipped
  assert.equal(waitAt(d, 'A', m('14:30')), 270)         // ...and A keeps their wait time
})

test('a busy tech is skipped; a tech off shift is skipped', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '11:00' }, { id: 'C', start: '09:00', end: '10:00' }], busy: { A: [['11:00', '12:00']] } })
  assert.equal(pick(d, '11:15'), 'B')
})

test('walk-in board lists free techs in wait-time order', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '10:00' }, { id: 'C', start: '11:00' }], turns: { A: [['09:00', 150]] } })
  const rows = techsForWalkIn(d, { serviceId: 'svc', start: m('12:00'), end: m('12:30') })
  assert.deepEqual(rows.map(r => r.techId), ['B', 'C', 'A']) // B 120, C 60, A 30
})

test('two friends arriving together go to the top two of the line', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '10:00' }, { id: 'C', start: '11:00' }] })
  const guests = [0, 1].map(() => ({ lines: [{ serviceId: 'svc', techId: null, duration: 60, price: 40 }] }))
  const got = assignAt(d, guests, m('12:00'))
  assert.deepEqual(new Set(got.map(x => x.techId)), new Set(['A', 'B']))
})

test('booking for later today counts the appointments booked before that time', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }], turns: { A: [['13:00', 120]] } })
  assert.equal(pick(d, '11:00'), pick(day({ techs: [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }] }), '11:00'))
  assert.equal(pick(d, '15:00'), 'B')
})

test('split shifts: no time builds between shifts; lunch inside a shift still counts', () => {
  assert.equal(shiftMinutesBefore([{ start: m('09:00'), end: m('12:00') }, { start: m('14:00'), end: m('18:00') }], m('15:00')), 240)
})

test('turns from the day: requests half, no-shows / cancelled / voided cost nothing, slip-only sales use catalog minutes', () => {
  const items = [
    { appointment_id: 'p1', tech_id: 'A', tech_requested: true, start_at: iso('09:00'), end_at: iso('10:00'), price: 50, appointment: { status: 'completed', slip_id: 's1' } },
    { appointment_id: 'p2', tech_id: 'A', start_at: iso('10:00'), end_at: iso('11:00'), price: 50, appointment: { status: 'no_show' } },
    { appointment_id: 'p3', tech_id: 'B', start_at: iso('09:00'), end_at: iso('10:30'), price: 50, appointment: { status: 'completed', slip_id: 's2' } },
    { appointment_id: 'p4', tech_id: 'B', start_at: iso('11:00'), end_at: iso('12:00'), price: 50, appointment: { status: 'booked' } },
  ]
  const slips = [
    { id: 's1', date: DATE, created_at: iso('10:05'), is_voided: false, line_items: [{ tech_id: 'A', service_id: 'gel', commission_amount: 20 }] },
    { id: 's2', date: DATE, created_at: iso('10:35'), is_voided: true, line_items: [{ tech_id: 'B', service_id: 'gel', commission_amount: 20 }] },
    { id: 's3', date: DATE, created_at: iso('13:00'), is_voided: false, line_items: [
      { tech_id: 'C', service_id: 'gel', commission_amount: 20 },
      { tech_id: 'C', service_id: 'card', is_gift_card: true },
    ] },
    { id: 's4', date: DATE, created_at: iso('14:00'), is_voided: true, line_items: [{ tech_id: 'C', service_id: 'gel' }] },
  ]
  const { turnsByDate } = summarizeDays({ items, slips, durationFor: id => (id === 'gel' ? 45 : 30) })
  const t = turnsByDate.get(DATE)
  assert.deepEqual(t.get('A'), [{ start: m('09:00'), minutes: 30 }])         // requested 60 → 30; no-show free; s1 not double counted
  assert.deepEqual(t.get('B'), [{ start: m('11:00'), minutes: 60 }])         // voided sale gives the time back
  assert.deepEqual(t.get('C'), [{ start: m('12:15'), minutes: 45 }])         // slip only: catalog minutes, gift card ignored
})

test('unknown or missing setting means the default (fair share)', () => {
  assert.equal(suggestModeOf(null), 'fair_share')
  assert.equal(suggestModeOf('nonsense'), 'fair_share')
  assert.equal(suggestModeOf('wait_time'), 'wait_time')
})

// ── Check-in (Today page) ────────────────────────────────────────────────────

test('all scheduled for 9:00, they check in 9:00 / 9:01 / 9:02: first in gets the first client, then the next', () => {
  const techs = [{ id: 'C', start: '09:00' }, { id: 'B', start: '09:00' }, { id: 'A', start: '09:00' }]
  const checkins = { A: '09:00', B: '09:01', C: '09:02' }
  assert.equal(pick(day({ techs, checkins, now: '09:05' }), '09:05'), 'A')
  const after = day({ techs, checkins, now: '09:10', turns: { A: [['09:05', 60]] } })
  assert.equal(pick(after, '09:10'), 'B')
})

test('checking in early adds no time; equal times go to whoever checked in first', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }]
  const d = day({ techs, checkins: { B: '08:40', A: '08:55' }, now: '09:00' })
  assert.equal(waitAt(d, 'A', m('09:30')), 30)
  assert.equal(waitAt(d, 'B', m('09:30')), 30)
  assert.equal(pick(d, '09:00'), 'B')
})

test('a late check-in starts the wait time from the check-in', () => {
  const d = day({ techs: [{ id: 'A', start: '09:00' }], checkins: { A: '09:30' }, now: '10:00' })
  assert.equal(waitAt(d, 'A', m('10:00')), 30)
})

test('once anyone checked in, techs not checked in are not offered now — but still for later, and not if nobody uses check-in', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }]
  const d = day({ techs, checkins: { B: '09:20' }, now: '09:30' })
  assert.equal(pick(d, '09:30'), 'B')            // A has more wait time on paper but isn't here
  assert.equal(pick(d, '11:00'), 'A')            // later today: assume A arrives as scheduled
  assert.equal(pick(day({ techs, now: '09:30' }), '09:30') != null, true) // nobody checked in → schedule
  const board = techsForWalkIn(d, { serviceId: 'svc', start: m('09:30'), end: m('10:00') })
  assert.deepEqual(board.filter(r => r.free).map(r => r.techId), ['B'])
})

test('check-ins only count in wait-time mode', () => {
  const techs = [{ id: 'A', start: '09:00', commission: 0 }, { id: 'B', start: '09:00', commission: 50 }]
  assert.equal(pick(day({ techs, mode: 'fair_share', checkins: { B: '09:00' }, now: '09:30' }), '09:30'), 'A')
})

test('check-in rows → minutes past salon midnight (seconds kept for order)', () => {
  const midnight = salonToUtc(DATE, 0).getTime()
  const map = checkinMap([
    { tech_id: 'A', checked_in_at: new Date(midnight + (9 * 60) * 60000 + 40000).toISOString() },
    { tech_id: 'B', checked_in_at: new Date(midnight + (9 * 60) * 60000 + 20000).toISOString() },
  ], midnight)
  assert.ok(map.get('B') < map.get('A'))
  assert.equal(Math.floor(map.get('A')), 540)
  assert.equal(tieRanks([{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }], DATE, map).get('B'), 0)
})

test('Today line: turn order with the first free tech next; busy techs keep their place', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }, { id: 'C', start: '09:00' }]
  const checkins = { A: '09:00', B: '09:01', C: '09:02' }
  // A took a 60-min client at 9:05 and is still busy at 9:30
  const d = day({ techs, checkins, now: '09:30', turns: { A: [['09:05', 60]] }, busy: { A: [['09:05', '10:05']] } })
  const line = lineOrder(d, m('09:30'))
  assert.deepEqual(line.map(r => r.techId), ['B', 'C', 'A'])
  assert.equal(line.find(r => r.free).techId, 'B')
  assert.equal(line.find(r => r.techId === 'A').busyUntil, m('10:05'))
  // not checked in yet → not "here"
  const d2 = day({ techs, checkins: { A: '09:00' }, now: '09:10' })
  assert.deepEqual(lineOrder(d2, m('09:10')).filter(r => r.free).map(r => r.techId), ['A'])
})

test('Today line: a booking within 30 minutes passes "Next" on, but the tech keeps their place', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '10:00' }]
  const d = day({ techs, busy: { A: [['14:00', '15:00']] }, turns: { A: [['14:00', 60]] } })
  const at150 = lineOrder(d, m('13:50'))
  assert.deepEqual(at150.map(r => r.techId), ['A', 'B'])        // A still first in line
  assert.equal(at150[0].bookedAt, m('14:00'))
  assert.equal(at150.find(r => r.free).techId, 'B')             // B gets "Next"
  const at125 = lineOrder(d, m('13:25'))                         // 35 min before: A is Next
  assert.equal(at125.find(r => r.free).techId, 'A')
  assert.equal(at125[0].bookedAt, null)
})

// ── Turn rotation settings (Admin → Settings → Turn rotation) ───────────────

test('settings: missing or bad values fall back to the defaults; values are clamped', () => {
  assert.deepEqual(rotationOptionsOf({}), ROTATION_DEFAULTS)
  const o = rotationOptionsOf({ rotation_request_pct: '150', rotation_booked_soon_min: 'x', rotation_require_checkin: 'false', rotation_early_checkin: 'true', rotation_breaks_count: 'false' })
  assert.deepEqual(o, { requestPct: 100, bookedSoonMin: 30, requireCheckin: false, earlyCheckinCounts: true, breaksCount: false })
})

test('setting: what a requested service costs (% of its time)', () => {
  assert.equal(turnMinutes(60, true, 25), 15)
  assert.equal(turnMinutes(60, true, 100), 60)
  const techs = [{ id: 'A', start: '09:00' }]
  const d = day({ techs, rotation: { requestPct: 25 } })
  const guests = [{ lines: [{ serviceId: 'svc', techId: 'A', duration: 60, price: 40 }] }]
  assert.equal(assignAt(d, guests, m('10:00')).length, 1) // requested tentative line uses 25%
})

test('setting: check-in not required → techs not checked in are still offered now', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '09:00' }]
  const d = day({ techs, checkins: { B: '09:20' }, now: '09:30', rotation: { requireCheckin: false } })
  assert.equal(pick(d, '09:30'), 'A')
})

test('setting: early check-in builds wait time', () => {
  const techs = [{ id: 'A', start: '09:00' }]
  assert.equal(waitAt(day({ techs, checkins: { A: '08:40' } }), 'A', m('09:30')), 30)
  assert.equal(waitAt(day({ techs, checkins: { A: '08:40' }, rotation: { earlyCheckinCounts: true } }), 'A', m('09:30')), 50)
})

test('setting: breaks do not build wait time', () => {
  const techs = [{ id: 'A', start: '09:00' }]
  const blocks = { A: [['12:00', '12:30']] }
  assert.equal(waitAt(day({ techs, blocks }), 'A', m('13:00')), 240)
  assert.equal(waitAt(day({ techs, blocks, rotation: { breaksCount: false } }), 'A', m('13:00')), 210)
  assert.equal(waitAt(day({ techs, blocks, rotation: { breaksCount: false } }), 'A', m('12:10')), 180) // part of the break so far
})

test('setting: "booked soon" cut-off on the Today line', () => {
  const techs = [{ id: 'A', start: '09:00' }, { id: 'B', start: '10:00' }]
  const busy = { A: [['14:00', '15:00']] }
  assert.equal(lineOrder(day({ techs, busy }), m('13:45')).find(r => r.free).techId, 'B')
  assert.equal(lineOrder(day({ techs, busy, rotation: { bookedSoonMin: 10 } }), m('13:45')).find(r => r.free).techId, 'A')
})
