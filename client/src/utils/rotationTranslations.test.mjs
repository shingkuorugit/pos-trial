import test from 'node:test'
import assert from 'node:assert/strict'
import { rotEn, rotVi } from './rotationTranslations.js'

test('turn rotation: every key exists in both languages, none empty', () => {
  assert.deepEqual(Object.keys(rotVi).sort(), Object.keys(rotEn).sort())
  for (const [k, v] of [...Object.entries(rotEn), ...Object.entries(rotVi)]) assert.ok(String(v).trim(), k)
})

test('placeholders match between languages', () => {
  const ph = s => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
  for (const k of Object.keys(rotEn)) assert.equal(ph(rotVi[k]), ph(rotEn[k]), k)
})
