import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanWindow, entryWantsDate, pickOfferStart, offerIsLive, offerExpiresAt, describeWindow, weekdayOf, datesToScan } from './waitlist.mjs'

const ctx = { today: '2026-12-14', lastDate: '2027-02-12' }

test('weekdayOf', () => {
  assert.equal(weekdayOf('2026-12-14'), 1) // Monday
  assert.equal(weekdayOf('2026-12-13'), 0)
})

test('cleanWindow accepts a normal request and normalises days', () => {
  const r = cleanWindow({ dateFrom: '2026-12-15', dateTo: '2026-12-20', days: [], startMin: 540, endMin: 780 }, ctx)
  assert.equal(r.ok, true)
  assert.equal(r.window.days, null)
  assert.deepEqual(cleanWindow({ dateFrom: '2026-12-15', dateTo: '2026-12-20', days: [5, 1, 1] }, ctx).window.days, [1, 5])
  assert.equal(cleanWindow({ dateFrom: '2026-12-15', dateTo: '2026-12-20', days: [0, 1, 2, 3, 4, 5, 6] }, ctx).window.days, null)
})

test('cleanWindow rejects bad input', () => {
  const bad = o => cleanWindow({ dateFrom: '2026-12-15', dateTo: '2026-12-20', ...o }, ctx).ok
  assert.equal(bad({ dateFrom: '2026-12-01' }), false) // past
  assert.equal(bad({ dateTo: '2026-12-10' }), false) // before start
  assert.equal(bad({ dateTo: '2027-03-01' }), false) // beyond booking window
  assert.equal(bad({ dateTo: '2027-02-12', dateFrom: '2026-12-14' }), false) // > 60 days
  assert.equal(bad({ startMin: 800, endMin: 700 }), false)
  assert.equal(bad({ days: [9] }), false)
  assert.equal(bad({ dateFrom: 'x' }), false)
})

const entry = { date_from: '2026-12-15', date_to: '2026-12-31', days_of_week: [1, 3], start_min: 600, end_min: 840 }

test('entryWantsDate checks range and weekday', () => {
  assert.equal(entryWantsDate(entry, '2026-12-16'), true) // Wed
  assert.equal(entryWantsDate(entry, '2026-12-17'), false) // Thu
  assert.equal(entryWantsDate(entry, '2027-01-04'), false) // out of range
  assert.equal(entryWantsDate({ ...entry, days_of_week: null }, '2026-12-17'), true)
})

test('pickOfferStart takes the earliest start inside the time range', () => {
  const slots = [{ start: 540 }, { start: 660 }, { start: 720 }, { start: 900 }]
  assert.equal(pickOfferStart(entry, '2026-12-16', slots), 660)
  assert.equal(pickOfferStart(entry, '2026-12-17', slots), null) // wrong weekday
  assert.equal(pickOfferStart(entry, '2026-12-16', [{ start: 900 }]), null)
})

test('pickOfferStart only offers earlier times to someone who already has a later booking', () => {
  const slots = [{ start: 660 }, { start: 720 }]
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, { date: '2026-12-16', start: 700 }), 660)
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, { date: '2026-12-16', start: 660 }), null)
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, { date: '2026-12-15', start: 700 }), null) // existing booking is earlier
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, { date: '2026-12-23', start: 600 }), 660)
})

test('pickOfferStart does not re-offer a time the person already ignored', () => {
  const slots = [{ start: 660 }, { start: 720 }]
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, null, [660]), 720)
  assert.equal(pickOfferStart(entry, '2026-12-16', slots, null, [660, 720]), null)
})

test('offers expire', () => {
  const now = Date.now()
  assert.equal(offerIsLive({ status: 'sent', expires_at: new Date(now + 60000).toISOString() }, now), true)
  assert.equal(offerIsLive({ status: 'sent', expires_at: new Date(now - 1).toISOString() }, now), false)
  assert.equal(offerIsLive({ status: 'claimed', expires_at: new Date(now + 60000).toISOString() }, now), false)
  assert.equal(Date.parse(offerExpiresAt(now, 30)) - now, 30 * 60000)
  assert.equal(Date.parse(offerExpiresAt(now, 1)) - now, 5 * 60000) // floor
})

test('describeWindow and datesToScan', () => {
  assert.match(describeWindow(entry), /Mon, Wed/)
  assert.match(describeWindow({ ...entry, days_of_week: null, start_min: 0, end_min: 1440 }), /Any day · any time/)
  assert.deepEqual(datesToScan([{ date_from: '2026-12-13', date_to: '2026-12-16' }], '2026-12-14'), ['2026-12-14', '2026-12-15', '2026-12-16'])
})
