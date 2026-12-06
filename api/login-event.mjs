// Vercel serverless entry for staff sign-in history. Logic: ./_lib/loginEvent.mjs
import { createClient } from '@supabase/supabase-js'
import { createLoginEventHandler } from './_lib/loginEvent.mjs'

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

export default createLoginEventHandler(getAdmin)
