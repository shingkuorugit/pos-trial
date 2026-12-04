import { supabase } from './supabase.js'

/**
 * Staff email invites (api/_lib/staffInvite.mjs). Owner actions send the signed-in
 * token; the public ones (info / accept) work from the emailed link alone.
 */
export async function staffInviteApi(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  let res
  try {
    res = await fetch('/api/staff-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      body: JSON.stringify({ action, ...payload }),
    })
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}
