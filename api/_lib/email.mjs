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
  const apiKey = process.env.RESEND_API_KEY
  const fromAddress = process.env.EMAIL_FROM_ADDRESS
  if (!apiKey || !fromAddress || !Array.isArray(to) || to.length === 0) return // not configured — skip quietly

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${(salonName || 'Booking notifications').replace(/[\r\n]/g, ' ')} <${fromAddress}>`,
        to,
        subject: String(subject ?? '').replace(/[\r\n]/g, ' ').slice(0, 200),
        text: String(text ?? ''),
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
