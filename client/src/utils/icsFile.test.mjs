import test from 'node:test'
import assert from 'node:assert/strict'
import { buildIcs } from './icsFile.mjs'
import { salonToUtc } from './schedule.mjs'

test('one event in UTC with escaped text and a reminder', () => {
  const ics = buildIcs({
    uid: 'ABC123@salon', title: 'Gel manicure, nail art; with Vina',
    start: salonToUtc('2026-12-13', 870), end: salonToUtc('2026-12-13', 945),
    location: '12 King St, Toronto', now: new Date('2026-12-10T00:00:00Z'),
  })
  assert.match(ics, /DTSTART:20261213T193000Z/) // 2:30pm Toronto (EST) = 19:30 UTC
  assert.match(ics, /DTEND:20261213T204500Z/)
  assert.match(ics, /SUMMARY:Gel manicure\\, nail art\; with Vina/)
  assert.match(ics, /LOCATION:12 King St\\, Toronto/)
  assert.match(ics, /TRIGGER:-PT2H/)
  assert.ok(ics.split('\r\n').every(l => l.length <= 75))
})
