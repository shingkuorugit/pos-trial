// ─────────────────────────────────────────────────────────────────────────────
// Staff notification emails — sent via Resend's HTTP API (no SDK dependency;
// a plain authenticated fetch is all this needs).
//
// This is best-effort only: a failed or unconfigured send must never break the
// booking/cancel/reschedule action that triggered it, so every path here
// swallows its own errors and simply skips sending.
//
// Env vars, set per salon in that salon's own Vercel project (see NEW_SALON.md):
//   RESEND_API_KEY      a SENDING-SCOPED key from the one shared Resend account
//                       used across every salon's deployment. Issue a SEPARATE
//                       key per salon (same account, same verified domain) —
//                       a compromised key then only ever affects that one
//                       salon, not the whole fleet, and Resend's own logs show
//                       you exactly which salon's key sent what.
//   EMAIL_FROM_ADDRESS  the one verified sending address, e.g.
//                       bookings@mail.yourplatform.com. Never a salon's own
//                       domain — the display name (the salon's name) is what
//                       makes each salon's mail look like its own.
// ─────────────────────────────────────────────────────────────────────────────

async function sendEmail({ to, fromName, subject, text, html, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY
  const fromAddress = process.env.EMAIL_FROM_ADDRESS
  if (!apiKey || !fromAddress) return // not configured — skip quietly

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${(fromName || 'Booking notifications').replace(/[\r\n]/g, ' ')} <${fromAddress}>`,
        to,
        subject: String(subject ?? '').replace(/[\r\n]/g, ' ').slice(0, 200),
        text: String(text ?? ''),
        ...(html ? { html: String(html) } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    })
    if (!res.ok) {
      console.error('[email] Resend rejected the send', res.status, await res.text().catch(() => ''))
    }
  } catch (err) {
    console.error('[email] send failed', err)
  }
}

/**
 * @param {object} opts
 *   to: string[]          recipient addresses — always the salon's OWN
 *                         server-side notify_emails list, never anything
 *                         derived from a public request.
 *   salonName: string     used as the From display name.
 *   subject: string
 *   text: string          plain-text body.
 *   replyTo?: string      e.g. the client's own email, so staff can reply
 *                         straight to them from their inbox.
 */
export async function sendStaffNotification({ to, salonName, subject, text, replyTo }) {
  if (!Array.isArray(to) || to.length === 0) return
  return sendEmail({ to, fromName: salonName, subject, text, replyTo })
}

/**
 * Client-facing confirmation/cancellation/reschedule email — gated at the
 * caller (api/_lib/booking.mjs's notifyClient) by app_settings.client_emails_disabled,
 * which defaults to 'true' (off) so a salon never emails a client until the
 * owner explicitly turns it on.
 * @param {object} opts
 *   to: string             the client's own email address.
 *   salonName: string      used as the From display name.
 *   subject: string
 *   text: string
 *   replyTo?: string       the salon's own contact address, so a client
 *                          reply reaches the salon, not this shared sender.
 */
export async function sendClientEmail({ to, salonName, subject, text, html, replyTo }) {
  if (!to) return
  return sendEmail({ to, fromName: salonName, subject, text, html, replyTo })
}

/** True when this deployment can send email (RESEND_API_KEY + EMAIL_FROM_ADDRESS set). */
export function emailConfigured() {
  return !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM_ADDRESS)
}

/**
 * Up to 100 client emails in one Resend batch call (Clients → Email clients).
 * Unlike the notification helpers above, this REPORTS failure, so the owner
 * sees which part of a send didn't go out.
 * @param emails [{ to, subject, text, html, replyTo?, headers? }]
 * @returns { ok: boolean, error?: string }
 */
export async function sendEmailBatch({ fromName, emails }) {
  const apiKey = process.env.RESEND_API_KEY
  const fromAddress = process.env.EMAIL_FROM_ADDRESS
  if (!apiKey || !fromAddress) return { ok: false, error: 'not_configured' }
  if (!emails.length) return { ok: true }
  if (emails.length > 100) throw new Error('sendEmailBatch: at most 100 emails per call')
  const from = `${(fromName || 'Nail Salon').replace(/[\r\n"<>]/g, ' ')} <${fromAddress}>`
  try {
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(emails.map(e => ({
        from,
        to: [e.to],
        subject: String(e.subject ?? '').replace(/[\r\n]/g, ' ').slice(0, 200),
        text: String(e.text ?? ''),
        html: String(e.html ?? ''),
        ...(e.replyTo ? { reply_to: e.replyTo } : {}),
        ...(e.headers ? { headers: e.headers } : {}),
      }))),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      console.error('[email] Resend rejected the batch', res.status, detail)
      return { ok: false, error: res.status === 429 ? 'rate_limited' : `rejected_${res.status}`, detail: detail.slice(0, 300) }
    }
    return { ok: true }
  } catch (err) {
    console.error('[email] batch failed', err)
    return { ok: false, error: 'network' }
  }
}
