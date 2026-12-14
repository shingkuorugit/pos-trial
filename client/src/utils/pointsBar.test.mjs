import test from 'node:test'
import assert from 'node:assert/strict'
import { creditsFor, pendingCredits, pointsBar, rewardText, pointsMessage } from './pointsBar.mjs'

test('credits per booking follow the checkout rule (floor)', () => {
  assert.equal(creditsFor(85, 10), 8)
  assert.equal(creditsFor(9.99, 10), 0)
  assert.equal(creditsFor(100, 0), 0)
  assert.equal(pendingCredits([{ subtotal: 45 }, { subtotal: 60 }, {}], 10), 10)
})

test('bar: solid = earned, striped = pending, full = goal', () => {
  const b = pointsBar({ earned: 310, pending: 85, goal: 500 })
  assert.equal(b.earnedPct, 62)
  assert.equal(Math.round(b.pendingPct), 17)
  assert.equal(b.after, 395)
  assert.equal(b.left, 105)
  assert.equal(b.reached, false)
})

test('bar never overflows the goal', () => {
  const b = pointsBar({ earned: 450, pending: 100, goal: 500 })
  assert.equal(b.earnedPct, 90)
  assert.equal(b.pendingPct, 10)
  assert.equal(b.reached, true)
  const over = pointsBar({ earned: 700, pending: 20, goal: 500 })
  assert.equal(over.earnedPct, 100)
  assert.equal(over.pendingPct, 0)
})

test('no goal = no bar', () => {
  const b = pointsBar({ earned: 5, pending: 2, goal: 0 })
  assert.equal(b.goal, 0)
  assert.equal(b.earnedPct + b.pendingPct, 0)
})

test('messages', () => {
  assert.equal(rewardText(500, 0.05), '$25 off')
  assert.equal(pointsMessage({ earned: 310, pending: 85, goal: 500, value: 0.05, when: 'your Dec 15 visit' }),
    "After your Dec 15 visit you'll have 395, just 105 from $25 off.")
  assert.equal(pointsMessage({ earned: 450, pending: 60, goal: 500, value: 0.05, when: 'your next 2 visits' }),
    "After your next 2 visits you'll have 510, enough for $25 off.")
  assert.equal(pointsMessage({ earned: 40, pending: 0, goal: 50 }), '10 more to your reward.')
  assert.equal(pointsMessage({ earned: 60, pending: 0, goal: 50, value: 1 }), 'Goal reached: $50 off. Just ask at checkout.')
  assert.equal(pointsMessage({ earned: 3, pending: 2, goal: 0, when: 'this visit' }), "After this visit you'll have 5.")
})
