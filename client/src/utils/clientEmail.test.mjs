import test from 'node:test'
import assert from 'node:assert/strict'
import { buildClientEmail } from '../../../api/_lib/clientEmail.mjs'
import { claimFor, bookingEmailMatchesClient } from '../../../api/_lib/booking.mjs'

const TOKEN = 'a'.repeat(64)
const summary = {
  code: 'NC3M8T5Q', date: '2026-12-10', start: 1155, end: 1215, status: 'booked',
  subtotal: 65, taxRate: 0.13, taxAmount: 8.45, total: 73.45,
  guests: [{ index: 0, name: 'Kenzie Ng', services: [{ name: 'Gel Manicure', tech: 'Chloe', price: 45 }, { name: 'Luxury Add-on', tech: 'Chloe', price: 20 }] }],
}
const appt = { customer_name: 'Kenzie Ng', booking_code: 'NC3M8T5Q', manage_token: TOKEN }
const salon = { name: 'Nail Gallery 859', address: '859 Jane St', phone: '1 416-555-0100', cutoffHours: 24 }
const base = { summary, appt, salon, baseUrl: 'https://book.example.com' }

test('confirmed email: friendly heading, calendar + manage links, phone without the leading 1', () => {
  const e = buildClientEmail({ ...base, kind: 'confirmed' })
  assert.match(e.html, /See you Thursday, Kenzie!/)
  assert.ok(e.html.includes(`/api/booking?ics=${TOKEN}`))
  assert.ok(e.html.includes('/book/manage?code=NC3M8T5Q'))
  assert.match(e.html, /416-555-0100/)
  assert.doesNotMatch(e.html, /1 416-555-0100/)
  assert.doesNotMatch(e.html, /Claim my credits/)
})

test('claim card only with credits, a manage token and a site address', () => {
  const claim = { credits: 2, goalText: 'Reach 10 credits for $50 off a visit.' }
  const e = buildClientEmail({ ...base, kind: 'confirmed', claim })
  assert.match(e.html, /Claim my credits/)
  assert.ok(e.html.includes(`/book/claim?t=${TOKEN}&amp;code=NC3M8T5Q`))
  assert.match(e.text, /book\/claim\?t=/)
  assert.doesNotMatch(buildClientEmail({ ...base, kind: 'confirmed', claim: { credits: 0 } }).html, /Claim my credits/)
  assert.doesNotMatch(buildClientEmail({ ...base, kind: 'confirmed', claim, baseUrl: '' }).html, /Claim my credits/)
  assert.doesNotMatch(buildClientEmail({ ...base, kind: 'confirmed', claim, appt: { ...appt, manage_token: 'nope' } }).html, /Claim my credits/)
})

test('cancellations: no buttons, no claim card, no calendar link', () => {
  for (const kind of ['cancelled', 'cancelled_salon', 'declined']) {
    const e = buildClientEmail({ ...base, kind, claim: { credits: 3 } })
    assert.doesNotMatch(e.html, /Add to calendar|Manage booking|Claim my credits|Running late/, kind)
    assert.doesNotMatch(e.html, /\?ics=/, kind)
  }
})

test('everything the client or owner typed is escaped', () => {
  const e = buildClientEmail({
    ...base, kind: 'confirmed',
    appt: { ...appt, customer_name: '<script>x</script> Ng' },
    salon: { ...salon, name: 'A & B <b>' },
  })
  assert.doesNotMatch(e.html, /<script>|<b>/)
  assert.match(e.html, /A &amp; B &lt;b&gt;/)
})

test('claimFor: credits = floor(subtotal / spend), only while loyalty is on', () => {
  const s = { loyaltyOn: true, loyaltySpend: 25, loyaltyValue: 5, loyaltyGoal: 10 }
  assert.equal(claimFor(s, { subtotal: 65 }).credits, 2)
  assert.equal(claimFor(s, { subtotal: 24.99 }).credits, 0)
  assert.equal(claimFor(s, { subtotal: 65 }).goalText, 'Reach 10 credits for $50 off a visit.')
  assert.equal(claimFor({ ...s, loyaltyGoal: 0 }, { subtotal: 65 }).goalText, '')
  assert.equal(claimFor({ ...s, loyaltyOn: false }, { subtotal: 65 }).credits, 0)
  assert.equal(claimFor({ ...s, loyaltySpend: 0 }, { subtotal: 65 }).credits, 0)
})

// Stand-in for the Supabase admin client: clients(email) + slips count
function fakeAdmin({ email = '', slips = 0 }) {
  const q = table => {
    const chain = {
      select: () => chain, eq: () => chain,
      maybeSingle: async () => ({ data: table === 'clients' ? { email } : null }),
      then: (res, rej) => Promise.resolve({ count: table === 'slips' ? slips : 0 }).then(res, rej),
    }
    return chain
  }
  return { from: q }
}

test('account from a booking only when the booking email is the client email on file', async () => {
  const appt = { client_id: 'c1', customer_email: 'Kenzie@Example.com' }
  assert.equal(await bookingEmailMatchesClient(fakeAdmin({ email: 'kenzie@example.com' }), appt), true)
  assert.equal(await bookingEmailMatchesClient(fakeAdmin({ email: 'other@example.com' }), appt), false)
  assert.equal(await bookingEmailMatchesClient(fakeAdmin({ email: '' }), appt), true, 'new client, no email yet')
  assert.equal(await bookingEmailMatchesClient(fakeAdmin({ email: '', slips: 3 }), appt), false, 'client with history and no email')
  assert.equal(await bookingEmailMatchesClient(fakeAdmin({ email: 'kenzie@example.com' }), { ...appt, client_id: null }), false)
})

test('claim card shows the progress bar to the reward goal when one is set', () => {
  const withGoal = buildClientEmail({ ...base, kind: 'confirmed', claim: { credits: 2, goal: 10, value: 5, goalText: 'Reach 10 credits for $50 off a visit.' } })
  assert.match(withGoal.html, /repeating-linear-gradient/)
  assert.match(withGoal.html, /10 · \$50 off/)
  assert.match(withGoal.html, /After this visit you&#39;ll have 2, just 8 from \$50 off\.|After this visit you'll have 2, just 8 from \$50 off\./)
  const noGoal = buildClientEmail({ ...base, kind: 'confirmed', claim: { credits: 2, goalText: '' } })
  assert.doesNotMatch(noGoal.html, /repeating-linear-gradient/)
})
