// Vercel serverless entry for Staff logins by email invite. Logic: ./_lib/staffInvite.mjs
import { createClient } from '@supabase/supabase-js'
import { createStaffInviteHandler } from './_lib/staffInvite.mjs'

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

export default createStaffInviteHandler(getAdmin)
