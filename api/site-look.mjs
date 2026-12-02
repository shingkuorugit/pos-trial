// Vercel serverless entry for Admin → Branding "Get my website's look". Logic: ./_lib/siteLook.mjs
import { createClient } from '@supabase/supabase-js'
import { createSiteLookHandler } from './_lib/siteLook.mjs'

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

export default createSiteLookHandler(getAdmin)
