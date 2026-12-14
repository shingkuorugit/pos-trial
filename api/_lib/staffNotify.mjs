// ─────────────────────────────────────────────────────────────────────────────
// Staff-triggered client email — "Send an email update to the client?" after a
// staff member moves an appointment on the Calendar. Unlike api/_lib/booking.mjs
// (the public, anonymous booking API), every call here must be a signed-in
// staff member: the client sends its own Supabase access token as a Bearer
// header, verified against auth.getUser() + user_profiles, the same pattern
// api/users.js uses for the owner-only user management endpoint.
//
// Calendar moves are written directly from the client to Supabase (RLS, no
// serverless function — see CLAUDE.md "Booking System"), so this endpoint
// only ever SENDS the email; it never touches appointment data itself.
// ─────────────────────────────────────────────────────────────────────────────
import { sendClientEmail } from './email.mjs'
import { summarize, claimFor, bookingEmailMatchesClient, staffWaitlistAction } from './booking.mjs'
import { runRebook, sendAccountInvite } from './clientMail.mjs'
import { buildClientEmail, siteBaseUrl } from './clientEmail.mjs'
import { parseNotifyEmails } from '../../client/src/utils/notifyEmails.mjs'
import { parseEmailPrefs, STAFF_ACTION_EMAIL } from '../../client/src/utils/emailPrefs.mjs'

const STAFF_ROLES = ['owner', 'manager', 'receptionist', 'tech']

/** The calling staff member ({ id, name }), or null if not a valid staff session. */
async function verifyStaff(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return null
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return null
  const { data: profile } = await admin.from('user_profiles').select('role, name').eq('id', user.id).single()
  if (!profile || !STAFF_ROLES.includes(profile.role)) return null
  return { id: user.id, name: profile.name, role: profile.role }
}

export function createNotifyHandler(getAdmin) {
  return async function notifyHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const admin = getAdmin()

    const staff = await verifyStaff(req, admin)
    if (!staff) return res.status(403).json({ error: 'Staff login required.' })

    let body = req.body ?? {}
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }
    // Waitlist (api/_lib/waitlist.mjs): add / remove / check for openings
    if (typeof body.action === 'string' && body.action.startsWith('waitlist-')) {
      try {
        return res.status(200).json(await staffWaitlistAction(admin, staff, body, req))
      } catch (err) {
        if (err?.status) return res.status(err.status).json({ error: err.message })
        console.error('[notify] waitlist', err)
        return res.status(500).json({ error: 'Something went wrong.' })
      }
    }
    // Checkout: email this client a sign-up link (creating the account from it verifies their email). Front desk only.
    if (body.action === 'client-invite') {
      if (staff.role === 'tech') return res.status(403).json({ error: 'Not allowed.' })
      try {
        return res.status(200).json(await sendAccountInvite(admin, req, String(body.clientId ?? '')))
      } catch (err) {
        if (err?.status) return res.status(err.status).json({ error: err.message })
        console.error('[notify] client-invite', err)
        return res.status(500).json({ error: 'Something went wrong.' })
      }
    }
    // Automatic rebook emails: any staff device opening the app lets the daily run happen (it gates itself, api/_lib/clientMail.mjs)
    if (body.action === 'rebook-tick') {
      try {
        const r = await runRebook(admin, req)
        return res.status(200).json({ ok: true, sent: r.sent ?? 0 })
      } catch (err) {
        console.error('[notify] rebook-tick', err)
        return res.status(200).json({ ok: false })
      }
    }
    const appointmentId = String(body.appointmentId ?? '')
    if (!appointmentId) return res.status(400).json({ error: 'appointmentId required.' })
    // Which email, and which appointment statuses it may be sent for — the
    // status is re-read from the DB, so a client can never be told something
    // that isn't true (e.g. "cancelled" for a booking that's still on).
    const ACTIONS = {
      reschedule: { kind: 'rescheduled', statuses: ['pending', 'booked', 'arrived'] },
      approve: { kind: 'confirmed', statuses: ['booked', 'arrived'] },
      cancel: { kind: 'cancelled_salon', statuses: ['cancelled'] },
      decline: { kind: 'declined', statuses: ['cancelled'] },
    }
    const action = ACTIONS[body.action]
    if (!action) return res.status(400).json({ error: 'Unknown action.' })

    try {
      const [{ data: appt }, { data: settingsRows }, { data: techs }] = await Promise.all([
        admin.from('appointments').select('*, items:appointment_items(*)').eq('id', appointmentId).maybeSingle(),
        admin.from('app_settings').select('key, value'),
        admin.from('nail_techs').select('id, name'),
      ])
      if (!appt) return res.status(404).json({ error: 'Appointment not found.' })

      const s = Object.fromEntries((settingsRows ?? []).map(r => [r.key, r.value]))
      // Same safe-by-default rule as the public booking API: anything but the
      // literal string 'false' means client emails stay blocked.
      if (s.client_emails_disabled !== 'false') return res.status(200).json({ sent: false, reason: 'disabled' })
      if (!appt.customer_email) return res.status(200).json({ sent: false, reason: 'no_email' })
      if (parseEmailPrefs(s.email_prefs)[STAFF_ACTION_EMAIL[body.action]] !== true) return res.status(200).json({ sent: false, reason: 'type_off' })
      if (!action.statuses.includes(appt.status)) return res.status(409).json({ error: 'This appointment has changed. Nothing was sent.' })

      const salonName = s.salon_name || 'Nail Salon'
      const taxRate = Math.max(0, Math.min(1, Number(s.tax_rate) || 0))
      const techMap = new Map((techs ?? []).map(tc => [tc.id, tc]))
      const summary = summarize(appt, techMap, new Map(), taxRate)
      const notifyEmails = parseNotifyEmails(s.notify_emails)

      // "Your credits are waiting" card: loyalty on and the client has no online account yet
      let claim = null
      if (['confirmed', 'rescheduled'].includes(action.kind) && appt.client_id) {
        const { data: acct } = await admin.from('client_accounts').select('id').eq('client_id', appt.client_id).maybeSingle()
        if (!acct && await bookingEmailMatchesClient(admin, appt)) {
          claim = claimFor({
            loyaltyOn: String(s.loyalty_enabled ?? '').toLowerCase() === 'true',
            loyaltySpend: Math.max(0, Number.parseFloat(s.loyalty_spend_threshold) || 0),
            loyaltyValue: Math.max(0, Number.parseFloat(s.loyalty_credit_value) || 0),
            loyaltyGoal: Math.max(0, Math.floor(Number(s.loyalty_reward_goal) || 0)),
          }, summary)
        }
      }
      const email = buildClientEmail({
        kind: action.kind, summary, appt, baseUrl: siteBaseUrl(req), claim,
        salon: {
          name: salonName, address: s.salon_address, mapsUrl: s.salon_maps_url, extraHtml: s.client_email_extra,
          logoUrl: s.salon_logo_url, websiteUrl: s.salon_website_url, websiteLabel: s.salon_website_label,
          brandColor: s.brand_color || '', phone: s.salon_phone || s.legal_contact_phone || '', cutoffHours: Number(s.booking_cancel_cutoff_hours ?? 24),
        },
      })
      await sendClientEmail({ to: appt.customer_email, salonName, ...email, replyTo: notifyEmails[0] })
      return res.status(200).json({ sent: true })
    } catch (err) {
      console.error('[notify]', err)
      return res.status(500).json({ error: 'Something went wrong sending the email.' })
    }
  }
}
