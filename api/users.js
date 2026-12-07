const { createClient } = require('@supabase/supabase-js')

const ROLES = ['owner', 'manager', 'receptionist', 'tech']

function adminClient() {
  return createClient(
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

/** The calling owner ({ id, name }) or null. */
async function verifyOwner(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return null
  const { data: { user }, error } = await admin.auth.getUser(token)
  // A bad server key looks like "not logged in" otherwise — surface it
  if (error && /api ?key|legacy/i.test(error.message ?? '')) {
    throw new Error(`Server key problem: ${error.message}. Check SUPABASE_SERVICE_ROLE_KEY in Vercel and redeploy.`)
  }
  if (!user) return null
  const { data: profile } = await admin.from('user_profiles').select('role, name').eq('id', user.id).single()
  return profile?.role === 'owner' ? { id: user.id, name: profile.name || user.email } : null
}

/** Point a login at a tech profile (or none). Keeps both link columns in step. */
async function linkTech(admin, userId, techId) {
  await admin.from('nail_techs').update({ user_id: null }).eq('user_id', userId)
  if (techId) {
    // A tech profile belongs to one login: unlink whoever had it before
    await admin.from('user_profiles').update({ tech_id: null }).eq('tech_id', techId).neq('id', userId)
    await admin.from('nail_techs').update({ user_id: userId }).eq('id', techId)
  }
  const { error } = await admin.from('user_profiles').update({ tech_id: techId || null }).eq('id', userId)
  return error
}

/** Best effort: record in the owner's activity log (migration 024/026). */
async function logActivity(admin, owner, row) {
  await admin.from('activity_log').insert({
    actor_id: owner.id, actor_name: owner.name, actor_kind: 'staff', entity: 'user', ...row,
  }).then(() => {}, () => {})
}

module.exports = async function handler(req, res) {
  if (!process.env.VITE_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Server is missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (Vercel → Environment Variables), then redeploy.' })
  }
  const admin = adminClient()

  let owner
  try { owner = await verifyOwner(req, admin) } catch (err) { return res.status(500).json({ error: err.message }) }
  if (!owner) return res.status(403).json({ error: 'Owner access required' })

  // ── GET — list all users with emails ──────────────────────────────────────
  if (req.method === 'GET') {
    const [{ data: profiles, error: pErr }, { data: listed, error: uErr }] = await Promise.all([
      admin.from('user_profiles').select('*').order('name'),
      admin.auth.admin.listUsers({ perPage: 1000 }),
    ])
    if (pErr || uErr) return res.status(500).json({ error: `Could not load logins: ${(pErr || uErr).message}` })
    const emailMap = {}
    ;(listed?.users ?? []).forEach(u => { emailMap[u.id] = u.email })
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
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unknown role' })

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

    if (techId) await linkTech(admin, newUser.id, techId)
    await logActivity(admin, owner, {
      entity_id: newUser.id, action: 'login_created', to_value: role, customer_name: name.trim(), detail: email.trim(),
    })

    return res.status(200).json({ id: newUser.id, name: name.trim(), role, email: email.trim() })
  }

  // ── PATCH — reset password, or change role / linked tech ───────────────────
  if (req.method === 'PATCH') {
    const { userId, password, role, techId, active } = req.body ?? {}
    if (!userId) return res.status(400).json({ error: 'userId required' })

    if (password !== undefined) {
      if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' })
      const { error } = await admin.auth.admin.updateUserById(userId, { password })
      if (error) return res.status(400).json({ error: error.message })
      return res.status(200).json({ ok: true })
    }

    const { data: target } = await admin.from('user_profiles').select('*').eq('id', userId).single()
    if (!target) return res.status(404).json({ error: 'Login not found' })

    if (role !== undefined && role !== target.role) {
      if (!ROLES.includes(role)) return res.status(400).json({ error: 'Unknown role' })
      if (userId === owner.id) return res.status(400).json({ error: "You can't change your own role. Ask another owner." })
      if (target.role === 'owner') {
        const { count } = await admin.from('user_profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner')
        if ((count ?? 0) <= 1) return res.status(400).json({ error: 'There must always be at least one owner.' })
      }
      const { error } = await admin.from('user_profiles').update({ role }).eq('id', userId)
      if (error) return res.status(400).json({ error: error.message })
      await logActivity(admin, owner, {
        entity_id: userId, action: 'role', from_value: target.role, to_value: role, customer_name: target.name,
        flagged: role === 'owner', flag_reason: role === 'owner' ? 'New owner — full access to everything' : null,
      })
    }

    // Deactivate / reactivate: reversible, unlike removing the login
    if (active !== undefined && (active !== false) !== (target.is_active !== false)) {
      if (!('is_active' in target)) return res.status(400).json({ error: 'Run migration 054 in Supabase first (deactivating logins).' })
      if (active === false) {
        if (userId === owner.id) return res.status(400).json({ error: "You can't deactivate your own login." })
        if (target.role === 'owner') {
          const { count } = await admin.from('user_profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner').eq('is_active', true)
          if ((count ?? 0) <= 1) return res.status(400).json({ error: 'There must always be at least one active owner.' })
        }
      }
      const { error: pe } = await admin.from('user_profiles').update({ is_active: active !== false }).eq('id', userId)
      if (pe) return res.status(400).json({ error: pe.message })
      // Block (or allow) signing in at Supabase Auth too; ~100 years = until reactivated
      const { error: be } = await admin.auth.admin.updateUserById(userId, { ban_duration: active === false ? '876000h' : 'none' })
      if (be) {
        await admin.from('user_profiles').update({ is_active: target.is_active !== false }).eq('id', userId) // undo
        return res.status(400).json({ error: be.message })
      }
      await logActivity(admin, owner, { entity_id: userId, action: active === false ? 'login_deactivated' : 'login_reactivated', customer_name: target.name, from_value: target.role })
    }

    if (techId !== undefined && (techId || null) !== (target.tech_id || null)) {
      const error = await linkTech(admin, userId, techId || null)
      if (error) return res.status(400).json({ error: error.message })
      await logActivity(admin, owner, { entity_id: userId, action: 'tech_link', to_value: techId || null, customer_name: target.name })
    }

    return res.status(200).json({ ok: true })
  }

  // ── DELETE — remove a user login ──────────────────────────────────────────
  if (req.method === 'DELETE') {
    const { userId } = req.body ?? {}
    if (!userId) return res.status(400).json({ error: 'userId required' })
    if (userId === owner.id) return res.status(400).json({ error: "You can't remove your own login." })

    const { data: target } = await admin.from('user_profiles').select('name, role').eq('id', userId).maybeSingle()
    await admin.from('nail_techs').update({ user_id: null }).eq('user_id', userId)
    await admin.from('user_profiles').delete().eq('id', userId)

    const { error: deleteErr } = await admin.auth.admin.deleteUser(userId)
    if (deleteErr) return res.status(500).json({ error: `Could not delete auth user: ${deleteErr.message}` })
    await logActivity(admin, owner, { entity_id: userId, action: 'login_removed', from_value: target?.role ?? null, customer_name: target?.name ?? null })

    return res.status(200).json({ ok: true })
  }

  res.status(405).end()
}
