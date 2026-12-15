import test from 'node:test'
import assert from 'node:assert/strict'
import { assignApptColors } from './calendar.js'

const appt = (id, startMin, endMin) => ({
  id, items: [{ start_at: new Date(Date.UTC(2026, 11, 14, 0, startMin)).toISOString(), end_at: new Date(Date.UTC(2026, 11, 14, 0, endMin)).toISOString() }],
})

test('back-to-back appointments never share a colour, whatever their ids hash to', () => {
  for (let i = 0; i < 200; i++) {
    const colors = assignApptColors([appt(`a${i}`, 600, 660), appt(`b${i}`, 660, 720), appt(`c${i}`, 720, 780)])
    assert.notEqual(colors.get(`a${i}`), colors.get(`b${i}`))
    assert.notEqual(colors.get(`b${i}`), colors.get(`c${i}`))
  }
})

test('every appointment gets a colour', () => {
  assert.equal(assignApptColors([appt('x', 600, 660)]).size, 1)
})
