import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentDraft, paymentPatch } from './paymentSettings.mjs'

test('draft shows tax as a percent and defaults the rest', () => {
  const d = paymentDraft({ tax_rate: 0.13 })
  assert.equal(d.tax_pct, '13')
  assert.equal(d.till_float, '150')
  assert.equal(d.close_variance_flag, '10')
  assert.equal(d.currency, 'CAD')
  assert.equal(d.credit_surcharge_mode, 'percent')
})
test('nothing changed = empty patch', () => {
  const d = paymentDraft({ tax_rate: 0.13, till_float: 200 })
  assert.deepEqual(paymentPatch({ ...d }, d), {})
})
test('only changed keys are written, numbers as numbers, tax back to a fraction', () => {
  const base = paymentDraft({ tax_rate: 0.13 })
  const patch = paymentPatch({ ...base, tax_pct: '15', credit_surcharge_value: '2.5', credit_surcharge_mode: 'fixed', currency: 'USD', cash_discount_pct: '' }, base)
  assert.deepEqual(patch, { tax_rate: 0.15, credit_surcharge_value: 2.5, credit_surcharge_mode: 'fixed', currency: 'USD' })
})
test('a cleared number box saves 0, a cleared tax box is left alone', () => {
  const base = paymentDraft({ tax_rate: 0.13, till_float: 150 })
  assert.deepEqual(paymentPatch({ ...base, till_float: '' }, base), { till_float: 0 })
  assert.deepEqual(paymentPatch({ ...base, tax_pct: '' }, base), {})
})
