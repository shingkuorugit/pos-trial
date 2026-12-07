import test from 'node:test'
import assert from 'node:assert/strict'
import { googleConfigured, buildAuthUrl, redirectUri, stateCookie, readStateCookie, readIdToken, landingUrl, newState, cleanCtx, ctxCookie, readCtxCookie } from '../../../api/_lib/googleSignin.mjs'

const tok = claims => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`
const good = { aud: 'cid', iss: 'https://accounts.google.com', sub: '123', email: 'Jane@Gmail.com', email_verified: true, name: 'Jane Doe', exp: Date.now() / 1000 + 600 }

test('needs both keys', () => {
  assert.equal(googleConfigured({}), false)
  assert.equal(googleConfigured({ GOOGLE_CLIENT_ID: 'a' }), false)
  assert.equal(googleConfigured({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' }), true)
})

test('auth url returns to the salon address, not a database url', () => {
  const u = new URL(buildAuthUrl({ clientId: 'cid', baseUrl: 'https://book.salon.com/', state: 's' }))
  assert.equal(u.searchParams.get('redirect_uri'), 'https://book.salon.com/api/booking')
  assert.equal(redirectUri('https://book.salon.com'), 'https://book.salon.com/api/booking')
  assert.equal(u.searchParams.get('scope'), 'openid email profile')
})

test('state cookie round-trips and rejects junk', () => {
  const st = newState()
  const c = stateCookie(st, true)
  assert.match(c, /HttpOnly/)
  assert.deepEqual(readStateCookie(`a=b; ${c.split(';')[0]}`), { state: st, remember: true })
  assert.equal(readStateCookie('g_oauth=nope'), null)
  assert.equal(readStateCookie(''), null)
})

test('id token: verified email for our app only', () => {
  assert.deepEqual(readIdToken(tok(good), 'cid'), { sub: '123', email: 'jane@gmail.com', name: 'Jane Doe' })
  assert.equal(readIdToken(tok({ ...good, aud: 'other' }), 'cid'), null)
  assert.equal(readIdToken(tok({ ...good, email_verified: false }), 'cid'), null)
  assert.equal(readIdToken(tok({ ...good, iss: 'https://evil.com' }), 'cid'), null)
  assert.equal(readIdToken(tok({ ...good, exp: 1 }), 'cid'), null)
  assert.equal(readIdToken('garbage', 'cid'), null)
})

test('session goes in the fragment, not the query', () => {
  const u = landingUrl('https://x.com', { session: 'abc', remember: true })
  assert.equal(u, 'https://x.com/book/google#s=abc&r=1')
  assert.equal(new URL(u).search, '')
})

test('context cookie carries the booking to attach and the resume flag, and rejects junk', () => {
  const ctx = cleanCtx({ token: 'abcDEF123_-xyz', code: 'ab3d5fgh', back: 'book' })
  assert.deepEqual(ctx, { link: { token: 'abcDEF123_-xyz', code: 'AB3D5FGH' }, back: 'book' })
  assert.deepEqual(readCtxCookie(ctxCookie(ctx).split(';')[0]), ctx)
  assert.deepEqual(cleanCtx({ token: 'x', code: '!!', back: 'evil' }), { link: null, back: null })
  assert.deepEqual(readCtxCookie('g_ctx=@@@'), { link: null, back: null })
  assert.equal(landingUrl('https://x.com', { session: 'abc', remember: false, back: 'book' }), 'https://x.com/book/google#s=abc&r=0&b=book')
})
