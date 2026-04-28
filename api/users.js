const { createClient } = require('@supabase/supabase-js')

function adminClient() {
  return createClient(
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function verifyOwner(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return false
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return false
  const { data: profile } = await admin.from('user_profiles').select('role').eq('id', user.id).single()
  return profile?.role === 'owner'
}

module.exports = async function handler(req, res) {
  const admin = adminClient()

  const isOwner = await verifyOwner(req, admin)
  if (!isOwner) return res.status(403).json({ error: 'Owner access required' })

  // ── GET — list all users with emails ──────────────────────────────────────
  if (req.method === 'GET') {
    const [{ data: profiles }, { data: { users: authUsers } }] = await Promise.all([
      admin.from('user_profiles').select('*').order('name'),
      admin.auth.admin.listUsers({ perPage: 1000 }),
    ])
    const emailMap = {}
    authUsers.forEach(u => { emailMap[u.id] = u.email })
    return res.status(200).json(
      (profiles ?? []).map(p => ({ ...p, email: emailMap[p.id] ?? '' }))
    )
  }

  // ── POST — create new user ────────────────────────────────────────────────
  if (req.method === 'POST') {
    const { email, password, name, role, techId } = req.body ?? {}

    if (!email?.trim() || !password || !name?.trim() || !role) {
      return res.status(400).json({ error: 'Email, password, name, and role are required' })
    }

    const { data, error: createErr } = await admin.auth.admin.createUser({
      email: email.trim(),
      password,
      email_confirm: true,
    })
    if (createErr) return res.status(400).json({ error: createErr.message })

    const newUser = data.user
    const { error: profileErr } = await admin.from('user_profiles').insert({
      id: newUser.id,
      role,
      name: name.trim(),
    })

    if (profileErr) {
      await admin.auth.admin.deleteUser(newUser.id)
      return res.status(500).json({ error: profileErr.message })
    }

    if (techId) {
      await admin.from('nail_techs').update({ user_id: newUser.id }).eq('id', techId)
    }

    return res.status(200).json({ id: newUser.id, name: name.trim(), role, email: email.trim() })
  }

  // ── PATCH — reset another user's password (admin, no current pw needed) ────
  if (req.method === 'PATCH') {
    const { userId, password } = req.body ?? {}
    if (!userId || !password) return res.status(400).json({ error: 'userId and password required' })
    if (password.length < 6)  return res.status(400).json({ error: 'Password must be at least 6 characters' })

    const { error } = await admin.auth.admin.updateUserById(userId, { password })
    if (error) return res.status(400).json({ error: error.message })

    return res.status(200).json({ ok: true })
  }

  // ── DELETE — remove a user login ──────────────────────────────────────────
  if (req.method === 'DELETE') {
    const { userId } = req.body ?? {}
    if (!userId) return res.status(400).json({ error: 'userId required' })

    await admin.from('nail_techs').update({ user_id: null }).eq('user_id', userId)
    await admin.from('user_profiles').delete().eq('id', userId)

    const { error: deleteErr } = await admin.auth.admin.deleteUser(userId)
    if (deleteErr) return res.status(500).json({ error: `Could not delete auth user: ${deleteErr.message}` })

    return res.status(200).json({ ok: true })
  }

  res.status(405).end()
}
