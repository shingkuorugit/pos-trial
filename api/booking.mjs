// Vercel serverless entry for the public booking API. Logic: ./_lib/booking.mjs
import { createClient } from '@supabase/supabase-js'
import { createBookingHandler } from './_lib/booking.mjs'

let admin = null
function getAdmin() {
  if (!admin) {
    admin = createClient(
      process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } },
    )
  }
  return admin
}

export default createBookingHandler(getAdmin)
