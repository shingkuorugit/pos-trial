import test from 'node:test'
import assert from 'node:assert/strict'
import { itemIssue, findHoursProblems, newlyAffected, patternsAfterSave, patternsAfterEnd, describeProblems } from './hoursProblems.mjs'
import { salonToUtc } from './schedule.mjs'

const MON = '2026-12-14' // a Monday
const at = (date, min) => salonToUtc(date, min).toISOString()
const item = (id, techId, date, from, to) => ({ id, tech_id: techId, start_at: at(date, from), end_at: at(date, to), active: true })
const nine5 = [1, 2, 3, 4, 5].map(day => ({ week: 1, day, start: '09:00', end: '17:00' }))
const pat = (techId, extra = {}) => ({ tech_id: techId, start_date: '2026-01-05', end_date: null, repeat_weeks: 1, shifts: nine5, ...extra })
const sd = (extra = {}) => ({ patterns: [pat('A')], overrides: [], timeOff: [], ...extra })
const active = new Set(['A', 'B'])

test('itemIssue: inside hours is fine, partly outside is flagged', () => {
  assert.equal(itemIssue(item('1', 'A', MON, 600, 660), sd()), null)
  assert.equal(itemIssue(item('2', 'A', MON, 16 * 60 + 30, 17 * 60 + 30), sd()).kind, 'outside')
  assert.equal(itemIssue(item('3', 'A', MON, 8 * 60, 9 * 60 + 30), sd()).kind, 'outside')
})

test('itemIssue: says why nobody is on duty', () => {
  assert.equal(itemIssue(item('1', 'A', '2026-12-13', 600, 660), sd()).kind, 'dayOff') // Sunday
  assert.equal(itemIssue(item('2', 'B', MON, 600, 660), sd()).kind, 'noHours')
  const off = sd({ timeOff: [{ tech_id: 'A', start_date: MON, end_date: MON, reason: 'Vacation' }] })
  assert.deepEqual(itemIssue(item('3', 'A', MON, 600, 660), off), { itemId: '3', techId: 'A', date: MON, start: 600, end: 660, kind: 'time_off', reason: 'Vacation' })
  const closed = sd({ timeOff: [{ tech_id: null, start_date: MON, end_date: MON, reason: 'Holiday' }] })
  assert.equal(itemIssue(item('4', 'A', MON, 600, 660), closed).kind, 'closed')
})

test('findHoursProblems: live, future services; inactive techs flagged; earliest first', () => {
  const appts = [
    { id: 'late', status: 'booked', customer_name: 'Late', items: [item('i1', 'A', '2026-12-20', 600, 660)] },   // Sunday
    { id: 'soon', status: 'pending', customer_name: 'Soon', items: [item('i2', 'A', '2026-12-19', 600, 660)] },  // Saturday
    { id: 'ok', status: 'booked', customer_name: 'Ok', items: [item('i3', 'A', MON, 600, 660)] },
    { id: 'done', status: 'completed', customer_name: 'Done', items: [item('i4', 'A', '2026-12-20', 600, 660)] },
    { id: 'past', status: 'booked', customer_name: 'Past', items: [item('i5', 'A', '2026-12-06', 600, 660)] },
    { id: 'gone', status: 'booked', customer_name: 'Gone', items: [{ ...item('i6', 'A', '2026-12-20', 600, 660), active: false }] },
    { id: 'inactive', status: 'booked', customer_name: 'Inactive', items: [item('i7', 'Z', '2026-12-20', 600, 660)] },
  ]
  const r = findHoursProblems({ appointments: appts, shiftData: sd(), activeTechIds: active, today: '2026-12-07' })
  assert.deepEqual(r.map(p => p.appt.id), ['soon', 'late', 'inactive'])
  assert.equal(r.find(p => p.appt.id === 'inactive').issues[0].kind, 'inactive')
})

test('newlyAffected only reports services that were fine before', () => {
  const a = { id: 'a', status: 'booked', items: [item('i1', 'A', MON, 600, 660)] }
  const b = { id: 'b', status: 'booked', items: [item('i2', 'A', '2026-12-13', 600, 660)] } // Sunday: already a problem
  const opts = { appointments: [a, b], activeTechIds: active, today: '2026-12-07' }
  const before = findHoursProblems({ ...opts, shiftData: sd() })
  const after = findHoursProblems({ ...opts, shiftData: sd({ timeOff: [{ tech_id: 'A', start_date: MON, end_date: MON }] }) })
  assert.deepEqual(before.map(p => p.appt.id), ['b'])
  assert.deepEqual(newlyAffected(before, after).map(p => p.appt.id), ['a'])
})

test('patternsAfterSave / patternsAfterEnd follow the same rules as the database calls', () => {
  const old = [pat('A'), pat('B')]
  const saved = patternsAfterSave(old, 'A', { startDate: '2026-12-10', repeatWeeks: 1, shifts: [] })
  assert.equal(saved.find(p => p.tech_id === 'A' && p.start_date === '2026-01-05').end_date, '2026-12-09')
  assert.equal(saved.filter(p => p.tech_id === 'A').length, 2)
  assert.equal(saved.find(p => p.tech_id === 'B').end_date, null)
  const ended = patternsAfterEnd(old, 'A', '2026-12-10')
  assert.equal(ended.find(p => p.tech_id === 'A').end_date, '2026-12-09')
  // saving empty hours really does leave a Monday booking with nobody on duty
  const appt = { id: 'a', status: 'booked', items: [item('i1', 'A', MON, 600, 660)] }
  const after = findHoursProblems({ appointments: [appt], shiftData: { patterns: saved, overrides: [], timeOff: [] }, activeTechIds: active, today: '2026-12-07' })
  assert.equal(after.length, 1)
})

test('describeProblems lists a few lines and counts the rest', () => {
  const mk = n => ({ appt: { customer_name: `C${n}` }, issues: [{ techId: 'A', date: MON, start: 600 }] })
  const text = describeProblems([mk(1), mk(2), mk(3)], [{ id: 'A', name: 'Mai' }], 2)
  assert.match(text, /C1 · .*10am \(Mai\)/)
  assert.match(text, /\+ 1$/)
})
