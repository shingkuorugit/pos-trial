// Clients -> Reviews: what to show for a visit. request = the review_requests row (or null).
// "reviewed" is ticked by the owner (Google doesn't say who reviewed); "opened" = the emailed button was opened.
export function reviewStatus(row) {
  const r = row?.request
  if (!r) return 'none'
  if (r.reviewed_at) return 'reviewed'
  if (r.opened_at) return 'opened'
  return 'sent'
}

/** Why a request can't be sent for this client, or '' (the server re-checks all of it). */
export function reviewBlocked(client) {
  if (!client || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(client.email ?? '').trim())) return 'no_email'
  if (client.marketing_consent_source === 'unsubscribe') return 'unsubscribed'
  return ''
}
