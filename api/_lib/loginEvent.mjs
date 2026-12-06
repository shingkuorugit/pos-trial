// ─────────────────────────────────────────────────────────────────────────────
// Staff sign-in history (optional, Admin → Security → Activity log options). Right after a
// successful staff login the browser calls this endpoint with its own access token and a random
// device id kept in localStorage. The server reads the IP address (the browser can't know it),
// remembers which devices each person has used (staff_devices, migration 049) and writes a
// "signed in" row to the owner's activity log, flagged when the device is new for that person.
// It only ever FLAGS — it never blocks a login. Off unless app_settings.login_tracking = 'true'.
// ─────────────────────────────────────────────────────────────────────────────

const STAFF_ROLES = ['owner', 'manager', 'receptionist', 'tech']
const MAX_IPS = 10

/** "Chrome on Windows" from a User-Agent string (rough on purpose). */
export function describeAgent(ua) {
  const s = String(ua ?? '')
  const os = /iPhone|iPad|iPod/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows'
    : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : 'unknown device'
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Firefox\/|FxiOS/.test(s) ? 'Firefox'
    : /Chrome\/|CriOS/.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

/** First address in x-forwarded-for (Vercel sets it), else the socket's. */
export function clientIpOf(headers = {}, socketIp = '') {
  const xf = headers['x-forwarded-for']
  const first = String(Array.isArray(xf) ? xf[0] : xf ?? '').split(',')[0].trim()
  return (first || String(headers['x-real-ip'] ?? '') || String(socketIp ?? '')).slice(0, 64)
}

export function cleanDeviceId(v) {
  const s = String(v ?? '')
  return /^[a-zA-Z0-9-]{16,64}$/.test(s) ? s : ''
}

/**
 * @param device       this person's saved row for this device, or null
 * @param deviceCount  how many devices this person already has on file
 * @returns { newDevice, newNetwork, flagged, reason, ips }
 * A person's very first device is the baseline (nothing to compare with), so it isn't flagged.
 * A known device on a new network is noted but not flagged: phones and home internet change IPs all the time.
 */
export function judgeLogin({ device, deviceCount, ip }) {
  const known = device?.ips ?? []
  const newDevice = !device
  const newNetwork = !!ip && !!device && !known.includes(ip)
  const ips = ip ? [ip, ...known.filter(x => x !== ip)].slice(0, MAX_IPS) : known
  const flagged = newDevice && deviceCount > 0
  return { newDevice, newNetwork, flagged, reason: flagged ? 'Signed in from a device not used before' : null, ips }
}

async function verifyStaff(req, admin) {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return null
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return null
  const { data: profile } = await admin.from('user_profiles').select('role, name').eq('id', user.id).single()
  if (!profile || !STAFF_ROLES.includes(profile.role)) return null
  return { id: user.id, name: profile.name || user.email || 'Staff', role: profile.role }
}

export function createLoginEventHandler(getAdmin) {
  return async function loginEventHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    const admin = getAdmin()
    try {
      const staff = await verifyStaff(req, admin)
      if (!staff) return res.status(403).json({ error: 'Staff login required.' })
      const { data: setting } = await admin.from('app_settings').select('value').eq('key', 'login_tracking').maybeSingle()
      if (setting?.value !== 'true') return res.status(200).json({ tracked: false })

      let body = req.body ?? {}
      if (typeof body === 'string') { try { body = JSON.parse(body) } catch { body = {} } }
      const deviceId = cleanDeviceId(body.deviceId)
      if (!deviceId) return res.status(400).json({ error: 'deviceId required.' })

      const ip = clientIpOf(req.headers, req.socket?.remoteAddress)
      const agent = describeAgent(req.headers['user-agent'])
      const [{ data: device }, { count }] = await Promise.all([
        admin.from('staff_devices').select('*').eq('user_id', staff.id).eq('device_id', deviceId).maybeSingle(),
        admin.from('staff_devices').select('device_id', { count: 'exact', head: true }).eq('user_id', staff.id),
      ])
      const j = judgeLogin({ device, deviceCount: count ?? 0, ip })
      const now = new Date().toISOString()
      const { error: upErr } = await admin.from('staff_devices').upsert({
        user_id: staff.id, device_id: deviceId, user_agent: agent, last_ip: ip || null, ips: j.ips,
        first_seen: device?.first_seen ?? now, last_seen: now, logins: (device?.logins ?? 0) + 1,
      })
      if (upErr) throw new Error(upErr.message)
      await admin.from('activity_log').insert({
        actor_id: staff.id, actor_name: staff.name, actor_kind: 'staff', entity: 'login', entity_id: staff.id,
        action: 'login', detail: `${agent}${ip ? ` · ${ip}` : ''}${j.newNetwork ? ' · new network' : ''}${j.newDevice && !j.flagged ? ' · first device on file' : ''}`,
        flagged: j.flagged, flag_reason: j.reason,
      })
      return res.status(200).json({ tracked: true, flagged: j.flagged })
    } catch (err) {
      console.error('[login-event]', err)
      return res.status(200).json({ tracked: false }) // never get in the way of a login
    }
  }
}
