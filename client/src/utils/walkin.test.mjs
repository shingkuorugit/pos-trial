import test from 'node:test'
import assert from 'node:assert/strict'
import { walkinEn, walkinVi } from './walkinTranslations.js'
import { svcName } from './serviceName.mjs'

test('walk-in strings exist in both languages, none empty, same placeholders', () => {
  assert.deepEqual(Object.keys(walkinVi).sort(), Object.keys(walkinEn).sort())
  for (const k of Object.keys(walkinEn)) {
    assert.ok(walkinEn[k].trim() && walkinVi[k].trim(), k)
    const ph = s => (s.match(/\{\w+\}/g) ?? []).sort().join()
    assert.equal(ph(walkinEn[k]), ph(walkinVi[k]), k)
  }
})

test('svcName uses the Vietnamese name only in Vietnamese and only when set', () => {
  const s = { name: 'Gel Manicure', name_vi: ' Sơn gel tay ' }
  assert.equal(svcName(s, 'vi'), 'Sơn gel tay')
  assert.equal(svcName(s, 'en'), 'Gel Manicure')
  assert.equal(svcName({ name: 'Gel Manicure', name_vi: '  ' }, 'vi'), 'Gel Manicure')
  assert.equal(svcName({ name: 'Gel Manicure' }, 'vi'), 'Gel Manicure')
  assert.equal(svcName(null, 'vi'), '')
})
