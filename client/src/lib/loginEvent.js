import { supabase } from './supabase.js'

// Optional staff sign-in history (Admin → Security). Called right after a successful staff login.
// A random id kept on this device lets the server tell "a device this person has used before" from
// a new one. It never blocks or delays a login: failures are ignored, and the server does nothing
// unless the owner has switched the history on.
const KEY = 'staff_device_id'

function deviceId() {
  try {
    let id = localStorage.getItem(KEY)
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id) }
    return id
  } catch { return '' }
}

export async function reportLogin() {
  try {
    const id = deviceId()
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!id || !token) return
    await fetch('/api/login-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ deviceId: id }),
    })
  } catch { /* never get in the way of a login */ }
}
