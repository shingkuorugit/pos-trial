// Vercel serverless entry for staff-triggered client emails. Logic: ./_lib/staffNotify.mjs
import { createClient } from '@supabase/supabase-js'
import { createNotifyHandler } from './_lib/staffNotify.mjs'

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

export default createNotifyHandler(getAdmin)
