import test from 'node:test'
import assert from 'node:assert/strict'
import { describeAgent, clientIpOf, cleanDeviceId, judgeLogin } from '../../../api/_lib/loginEvent.mjs'

test('describeAgent gives a short readable label', () => {
  assert.equal(describeAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'), 'Chrome on Windows')
  assert.equal(describeAgent('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari/604.1'), 'Safari on iOS')
  assert.equal(describeAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120'), 'Edge on Windows')
  assert.equal(describeAgent(''), 'Browser on unknown device')
})

test('clientIpOf takes the first forwarded address', () => {
  assert.equal(clientIpOf({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }, '::1'), '1.2.3.4')
  assert.equal(clientIpOf({}, '9.9.9.9'), '9.9.9.9')
})

test('cleanDeviceId only accepts a random-looking id', () => {
  assert.equal(cleanDeviceId('0b3f1c9e-8a7d-4c1e-9f2a-123456789abc'), '0b3f1c9e-8a7d-4c1e-9f2a-123456789abc')
  assert.equal(cleanDeviceId('x'), '')
  assert.equal(cleanDeviceId('<script>alert(1)</script>'), '')
})

test('a person\'s first device is the baseline and is not flagged', () => {
  const j = judgeLogin({ device: null, deviceCount: 0, ip: '1.1.1.1' })
  assert.equal(j.newDevice, true)
  assert.equal(j.flagged, false)
})

test('a second, new device is flagged', () => {
  const j = judgeLogin({ device: null, deviceCount: 1, ip: '1.1.1.1' })
  assert.equal(j.flagged, true)
  assert.ok(j.reason)
})

test('a known device on a new network is noted, not flagged, and the network is remembered', () => {
  const j = judgeLogin({ device: { ips: ['1.1.1.1'] }, deviceCount: 2, ip: '2.2.2.2' })
  assert.equal(j.newNetwork, true)
  assert.equal(j.flagged, false)
  assert.deepEqual(j.ips, ['2.2.2.2', '1.1.1.1'])
})

test('remembered networks are capped', () => {
  const ips = Array.from({ length: 10 }, (_, i) => `9.9.9.${i}`)
  assert.equal(judgeLogin({ device: { ips }, deviceCount: 1, ip: '8.8.8.8' }).ips.length, 10)
})
