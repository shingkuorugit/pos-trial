import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewStatus, reviewBlocked } from './reviews.mjs'

test('status follows the request: none -> sent -> opened -> reviewed', () => {
  assert.equal(reviewStatus({ request: null }), 'none')
  assert.equal(reviewStatus({ request: { sent_at: 'x' } }), 'sent')
  assert.equal(reviewStatus({ request: { sent_at: 'x', opened_at: 'y' } }), 'opened')
  assert.equal(reviewStatus({ request: { sent_at: 'x', opened_at: 'y', reviewed_at: 'z' } }), 'reviewed')
  assert.equal(reviewStatus({ request: { sent_at: 'x', reviewed_at: 'z' } }), 'reviewed')
})
test('blocked: no email or unsubscribed', () => {
  assert.equal(reviewBlocked({ email: 'a@b.co' }), '')
  assert.equal(reviewBlocked({ email: '' }), 'no_email')
  assert.equal(reviewBlocked(null), 'no_email')
  assert.equal(reviewBlocked({ email: 'a@b.co', marketing_consent_source: 'unsubscribe' }), 'unsubscribed')
})
