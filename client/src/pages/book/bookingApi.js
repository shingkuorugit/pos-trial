// Calls the public booking API (api/booking.mjs). Never uses the staff Supabase client.
export async function bookingApi(action, payload = {}) {
  let res
  try {
    res = await fetch('/api/booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    })
  } catch {
    throw Object.assign(new Error('Could not reach the salon. Check your connection and try again.'), { code: 'NETWORK' })
  }
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) {
    throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { code: data.code, status: res.status })
  }
  return data
}
