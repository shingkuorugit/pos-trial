// Vercel serverless entry for Clients → Email clients (owner only). Logic: ./_lib/clientMail.mjs
import { createClient } from '@supabase/supabase-js'
import { createClientMailHandler } from './_lib/clientMail.mjs'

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

export default createClientMailHandler(getAdmin)
