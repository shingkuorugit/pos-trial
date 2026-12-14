import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db.js'
import { supabase } from '../lib/supabase.js'
import { staffInviteApi } from '../lib/staffInviteApi.js'
import { fill } from '../utils/adminTranslations.js'
import { useLanguage } from '../context/LanguageContext'
import { Plus, Edit2, UserPlus, Eye, EyeOff, Trash2, KeyRound, ShieldCheck, Scissors, Camera, Loader2, ChevronDown } from 'lucide-react'
import { SetupReviewBanner } from '../components/SetupReview.jsx'
import { ROLES } from '../utils/roles.js'
import SearchableSelect from '../components/SearchableSelect.jsx'
import { useAuth } from '../context/AuthContext'
import ArchiveTechDialog from '../components/ArchiveTechDialog.jsx'
import Switch from '../components/Switch.jsx'
import AllTechsSwitch from '../components/AllTechsSwitch.jsx'
import { toast } from '../components/Toast.jsx'
import { useDragSort, moveItem, DragHandle, OrderArrows } from '../components/DragSort.jsx'
import { emailCase, nameCase } from '../utils/textCase.mjs'
import SecurityOptions from './admin/SecuritySettings.jsx'
import { CommissionBasisInstant } from '../components/MoneyCards.jsx'


const ROLE_COLORS = {
  owner:   'bg-purple-50 text-purple-700',
  manager: 'bg-blue-50 text-blue-700',
  receptionist: 'bg-amber-50 text-amber-700',
  tech:    'bg-green-50 text-green-700',
}

const EMPTY_DRAFT = { name: '', commission_pct: '', is_active: true }
const EMPTY_LOGIN = { name: '', email: '', password: '', role: 'tech', techId: '', mode: 'invite' } // mode: 'invite' (emailed link) | 'password' (owner sets it)

/**
 * The tech's round photo on Admin → Nail Techs: click to add or change it
 * (shown to clients when they pick a professional on /book). Saves at once.
 */
function TechPhoto({ tech, onChanged }) {
  const { t } = useLanguage()
  const inputRef = useRef(null)
  const [busy, setBusy] = useState(false)

  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try { await db.uploadTechPhoto(tech.id, file); await onChanged(); toast(t.tp_saved) } catch (err) { toast(err.message, 'error') }
    setBusy(false)
  }
  async function remove(e) {
    e.stopPropagation()
    setBusy(true)
    try { await db.removeTechPhoto(tech.id); await onChanged(); toast(t.tp_removed) } catch (err) { toast(err.message, 'error') }
    setBusy(false)
  }

  return (
    <div className="relative shrink-0 group">
      <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
        title={tech.photo_url ? t.tp_change : t.tp_add} aria-label={tech.photo_url ? t.tp_change : t.tp_add}
        className="relative w-12 h-12 rounded-full overflow-hidden bg-pink-100 flex items-center justify-center hover:ring-2 hover:ring-pink-300 disabled:opacity-60">
        {tech.photo_url
          ? <img src={tech.photo_url} alt="" className="w-full h-full object-cover" />
          : <span className="text-base font-bold text-pink-700">{tech.name.charAt(0).toUpperCase()}</span>}
        {busy && <span className="absolute inset-0 bg-white/70 flex items-center justify-center"><Loader2 size={16} className="animate-spin text-pink-600" /></span>}
      </button>
      <span className="absolute -right-0.5 -bottom-0.5 w-5 h-5 rounded-full bg-white border border-gray-200 flex items-center justify-center text-gray-600 pointer-events-none">
        <Camera size={11} />
      </span>
      {tech.photo_url && !busy && (
        <button type="button" onClick={remove} title={t.tp_remove} aria-label={t.tp_remove}
          className="absolute -left-1 -top-1 w-5 h-5 rounded-full bg-white border border-gray-200 text-gray-500 hover:text-red-600 text-xs leading-none hidden group-hover:flex items-center justify-center">
          ×
        </button>
      )}
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} className="hidden" />
    </div>
  )
}

function TechEditForm({ draft, setDraft, onSave, onCancel, title }) {
  const { t } = useLanguage()
  return (
    <form onSubmit={onSave} className="bg-white rounded-xl border-2 border-pink-300 p-5">
      <p className="text-xs font-semibold text-pink-600 uppercase tracking-wide mb-4">{title}</p>
      <div className="flex flex-col gap-4 mb-5">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_fullName} *</label>
          <input
            required autoFocus
            value={draft.name}
            onChange={e => setDraft(d => ({ ...d, name: nameCase(e.target.value) }))}
            placeholder="e.g. Amy Nguyen"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_commissionRate} *</label>
          <div className="flex items-center gap-2">
            <input
              required type="number" step="0.1" min="0" max="100"
              value={draft.commission_pct}
              onChange={e => setDraft(d => ({ ...d, commission_pct: e.target.value }))}
              placeholder="e.g. 45"
              className="w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
            <span className="text-sm text-gray-500 font-medium">%</span>
            <span className="text-xs text-gray-400 ml-1">{t.staff_commissionHint}</span>
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.staff_cancel}</button>
        <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700">{t.staff_saveChanges}</button>
      </div>
    </form>
  )
}

async function apiRequest(method, body) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''
  const res = await fetch('/api/users', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

/**
 * section 'techs'  → Admin → Nail Techs (tech list)
 * section 'logins' → Admin → Logins & Security (staff logins, roles, passwords)
 * One component so both share the same data loading (logins link to techs).
 */
export default function StaffSettings({ section = 'techs' }) {
  const { user: currentUser } = useAuth()
  const { t } = useLanguage()

  // ── Tech profile state ─────────────────────────────────────────────────────
  const [techs,     setTechs]     = useState([])
  const [loading,   setLoading]   = useState(true)
  const [editingId, setEditingId] = useState(null)
  const [draft,     setDraft]     = useState(EMPTY_DRAFT)
  const [archiving, setArchiving] = useState(null)

  // ── Login state ────────────────────────────────────────────────────────────
  const [users,        setUsers]        = useState([])
  const [usersLoading, setUsersLoading] = useState(true)
  const [showAddLogin, setShowAddLogin] = useState(false)
  const [loginDraft,   setLoginDraft]   = useState(EMPTY_LOGIN)
  const [showPassword, setShowPassword] = useState(false)
  const [loginError,   setLoginError]   = useState('')
  const [loginSaving,  setLoginSaving]  = useState(false)
  // Email invites (api/_lib/staffInvite.mjs): can this deployment send them, and who hasn't accepted yet
  const [inviteReady, setInviteReady] = useState(null) // null = still checking
  const [invites,     setInvites]     = useState([])
  const [inviteBusy,  setInviteBusy]  = useState(null) // invite id being resent / cancelled
  const [usersError,   setUsersError]   = useState('')

  useEffect(() => {
    Promise.all([db.getTechs(), fetchUsers()]).then(([techData]) => {
      setTechs(techData)
      setLoading(false)
    })
  }, [])

  async function fetchUsers() {
    setUsersLoading(true)
    const { ok, data } = await apiRequest('GET').catch(err => ({ ok: false, data: { error: err.message } }))
    if (ok) { setUsers(data); setUsersError('') }
    // Don't show "No logins yet" when the list simply failed to load
    else setUsersError(data?.error || 'Could not load logins.')
    setUsersLoading(false)
  }

  function fetchInvites() {
    return Promise.all([staffInviteApi('status'), staffInviteApi('list')])
      .then(([st, list]) => { setInviteReady(!!st.configured); setInvites(list.invites ?? []) })
      .catch(() => setInviteReady(false)) // migration 043 not run, or no server: the password option still works
  }
  useEffect(() => { if (section === 'logins') fetchInvites() }, [section])

  async function resendInvite(inv) {
    setInviteBusy(inv.id)
    try { await staffInviteApi('resend', { id: inv.id }); await fetchInvites(); toast(fill(t.inv_resent, { email: inv.email })) } catch (err) { toast(err.message, 'error') }
    setInviteBusy(null)
  }
  async function cancelInvite(inv) {
    if (!confirm(fill(t.inv_cancelConfirm, { email: inv.email }))) return
    setInviteBusy(inv.id)
    try { await staffInviteApi('revoke', { id: inv.id }); await fetchInvites(); toast(t.inv_cancelled) } catch (err) { toast(err.message, 'error') }
    setInviteBusy(null)
  }

  async function refreshTechs() {
    setTechs(await db.getTechs())
  }

  // ── Tech handlers ──────────────────────────────────────────────────────────
  function startAdd()   { setEditingId('new'); setDraft(EMPTY_DRAFT) }
  function cancelEdit() { setEditingId(null);  setDraft(EMPTY_DRAFT) }

  function startEdit(tech) {
    setEditingId(tech.id)
    setDraft({ name: tech.name, commission_pct: String((tech.commission_pct * 100).toFixed(1)), is_active: tech.is_active })
  }

  async function handleSave(e) {
    e.preventDefault()
    const pct = parseFloat(draft.commission_pct)
    if (isNaN(pct) || pct < 0 || pct > 100) return
    const payload = { name: draft.name.trim(), commission_pct: pct / 100, is_active: draft.is_active }
    if (editingId === 'new') await db.addTech({ ...payload, sort_order: techs.length })
    else await db.updateTech(editingId, payload)
    cancelEdit()
    await refreshTechs()
    toast(t.sb_saved)
  }

  async function restore(tech) {
    await db.setTechArchived(tech.id, false)
    await refreshTechs()
    toast(t.sb_saved)
  }

  // ── Password reset state ───────────────────────────────────────────────────
  const [pwUserId,    setPwUserId]    = useState(null)   // which row is open
  const [pwEmail,     setPwEmail]     = useState('')     // email of that user
  const [isSelf,      setIsSelf]      = useState(false)  // is it the logged-in user?
  const [pwCurrent,   setPwCurrent]   = useState('')
  const [pwNew,       setPwNew]       = useState('')
  const [pwConfirm,   setPwConfirm]   = useState('')
  const [pwShowCur,   setPwShowCur]   = useState(false)
  const [pwShowNew,   setPwShowNew]   = useState(false)
  const [pwShowCon,   setPwShowCon]   = useState(false)
  const [pwError,     setPwError]     = useState('')
  const [pwSuccess,   setPwSuccess]   = useState(false)
  const [pwSaving,    setPwSaving]    = useState(false)
  const [pwManual,    setPwManual]    = useState(false)  // owner chose "set a password myself" instead of emailing a link
  const [resetSending, setResetSending] = useState(false)

  function openPwForm(u) {
    setAccessFor(null)
    setPwUserId(u.id)
    setPwEmail(u.email)
    setIsSelf(u.id === currentUser?.id)
    setPwCurrent(''); setPwNew(''); setPwConfirm('')
    setPwError(''); setPwSuccess(false); setPwManual(false)
    setPwShowCur(false); setPwShowNew(false); setPwShowCon(false)
  }
  function closePwForm() { setPwUserId(null) }

  // Owner presses this: a one-time link goes to the email the login already has (api/_lib/staffInvite.mjs)
  async function sendResetLink(u) {
    setPwError(''); setResetSending(true)
    try {
      const r = await staffInviteApi('send-reset', { userId: u.id })
      closePwForm()
      toast(fill(t.rs_sent, { email: r.email }))
    } catch (err) { setPwError(err.message) }
    setResetSending(false)
  }

  async function handlePasswordReset(e) {
    e.preventDefault()
    setPwError(''); setPwSuccess(false)
    if (pwNew.length < 6)                  { setPwError(t.staff_pwTooShort); return }
    if (pwNew !== pwConfirm)               { setPwError(t.staff_pwMismatch); return }
    if (isSelf && !pwCurrent)              { setPwError(t.staff_pwNoCurrent); return }
    setPwSaving(true)

    if (isSelf) {
      // Verify current password first
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: pwEmail, password: pwCurrent,
      })
      if (verifyErr) { setPwError(t.staff_pwIncorrect); setPwSaving(false); return }
      // Update password
      const { error: updateErr } = await supabase.auth.updateUser({ password: pwNew })
      if (updateErr) { setPwError(updateErr.message); setPwSaving(false); return }
    } else {
      // Admin reset — no current password needed
      const { ok, data } = await apiRequest('PATCH', { userId: pwUserId, password: pwNew })
      if (!ok) { setPwError(data.error ?? t.staff_pwFailed); setPwSaving(false); return }
    }

    setPwSuccess(true)
    setPwCurrent(''); setPwNew(''); setPwConfirm('')
    setPwSaving(false)
  }

  // ── Access (role + linked tech) editor ─────────────────────────────────────
  const [accessFor,    setAccessFor]    = useState(null) // userId
  const [accessDraft,  setAccessDraft]  = useState({ role: 'tech', techId: '' })
  const [accessError,  setAccessError]  = useState('')
  const [accessSaving, setAccessSaving] = useState(false)

  function openAccess(u) {
    closePwForm()
    setAccessFor(u.id)
    setAccessDraft({ role: u.role, techId: u.tech_id ?? '' })
    setAccessError('')
  }

  async function saveAccess(u) {
    setAccessError('')
    if (accessDraft.role === 'owner' && u.role !== 'owner' &&
        !confirm(`Make ${u.name} an owner? Owners have full access, including payroll, staff logins and the activity log.`)) return
    setAccessSaving(true)
    const body = { userId: u.id }
    if (accessDraft.role !== u.role) body.role = accessDraft.role
    if ((accessDraft.techId || null) !== (u.tech_id || null)) body.techId = accessDraft.techId || null
    if (Object.keys(body).length > 1) {
      const { ok, data } = await apiRequest('PATCH', body)
      if (!ok) { setAccessError(data.error ?? 'Could not save'); setAccessSaving(false); return }
      await fetchUsers()
      toast(t.sb_saved)
    }
    setAccessSaving(false)
    setAccessFor(null)
  }

  // ── Login handlers ─────────────────────────────────────────────────────────
  async function handleCreateLogin(e) {
    e.preventDefault()
    setLoginError('')
    setLoginSaving(true)
    if (loginDraft.mode === 'invite') {
      try {
        await staffInviteApi('create', { email: loginDraft.email.trim(), name: loginDraft.name.trim(), role: loginDraft.role, techId: loginDraft.techId || null })
        setShowAddLogin(false); setLoginDraft(EMPTY_LOGIN)
        await fetchInvites()
        toast(fill(t.inv_sent, { email: loginDraft.email.trim() }))
      } catch (err) { setLoginError(err.message) }
      setLoginSaving(false)
      return
    }
    const { ok, data } = await apiRequest('POST', {
      email:    loginDraft.email.trim(),
      password: loginDraft.password,
      name:     loginDraft.name.trim(),
      role:     loginDraft.role,
      techId:   loginDraft.techId || null,
    })
    if (!ok) {
      setLoginError(data.error ?? t.staff_pwFailed)
      setLoginSaving(false)
      return
    }
    setShowAddLogin(false)
    setLoginDraft(EMPTY_LOGIN)
    await fetchUsers()
    setLoginSaving(false)
    toast(t.toast_loginCreated)
  }

  const [statusBusy, setStatusBusy] = useState(false)
  async function setLoginActive(u, active) {
    if (!active && !confirm(fill(t.st_deactivateQ, { name: u.name }))) return
    setStatusBusy(true); setAccessError('')
    const { ok, data } = await apiRequest('PATCH', { userId: u.id, active })
    setStatusBusy(false)
    if (!ok) { setAccessError(data.error ?? 'Could not save'); return }
    await fetchUsers()
    toast(active ? t.st_reactivated : t.st_deactivated)
  }

  async function handleDeleteLogin(userId, name) {
    if (!confirm(`Remove login for ${name}? They will no longer be able to sign in.`)) return
    await apiRequest('DELETE', { userId })
    await fetchUsers()
    toast(t.toast_deleted)
  }

  const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)
  const activeTechs   = techs.filter(t => t.is_active).sort(byOrder)
  const inactiveTechs = techs.filter(t => !t.is_active)

  // Order of active techs = calendar columns, Staff hours and the booking page list.
  const techSort = useDragSort(activeTechs.length, async (from, to) => {
    const next = moveItem(activeTechs, from, to)
    const changed = next.map((x, i) => ({ id: x.id, sort_order: i, was: x.sort_order ?? 0 })).filter(c => c.sort_order !== c.was)
    setTechs(list => list.map(x => { const c = changed.find(y => y.id === x.id); return c ? { ...x, sort_order: c.sort_order } : x }))
    try {
      for (const c of changed) await db.updateTech(c.id, { sort_order: c.sort_order })
      toast(t.toast_orderSaved)
    } catch (err) { toast(err.message || t.ad_saveFailed, 'error'); await refreshTechs() }
  })

  if (loading) return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>

  return (
    <div className="max-w-xl mx-auto">
      {section === 'techs' && <>
      <SetupReviewBanner area="techs" />

      {/* ── Tech Profiles ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.techs_title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">{activeTechs.length} {t.staff_activeCount} · {inactiveTechs.length} {t.staff_inactiveCount}</p>
          <p className="text-xs text-gray-400 mt-1">{t.st_techsIntro}</p>
          {activeTechs.length > 1 && <p className="text-xs text-gray-400 mt-1">{t.st_orderHint}</p>}
          <p className="text-xs text-gray-400 mt-1">{t.tp_hint}</p>
        </div>
        <button
          onClick={startAdd}
          disabled={editingId !== null}
          className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus size={16} /> {t.staff_addTech}
        </button>
      </div>

      <AllTechsSwitch />

      <div className="flex flex-col gap-3 mb-10">
        {editingId === 'new' && (
          <TechEditForm draft={draft} setDraft={setDraft} onSave={handleSave} onCancel={cancelEdit} title={t.staff_newTech} />
        )}
        {[...activeTechs, ...inactiveTechs].map((tech, ti) => (
          editingId === tech.id ? (
            <TechEditForm key={tech.id} draft={draft} setDraft={setDraft} onSave={handleSave} onCancel={cancelEdit} title={`${t.staff_editing} — ${tech.name}`} />
          ) : (
            <div key={tech.id} {...(tech.is_active ? techSort.rowProps(ti) : {})}
              className={`bg-white rounded-xl border border-gray-200 pl-2 pr-5 py-4 flex items-center justify-between gap-4 ${!tech.is_active ? 'opacity-50' : ''} ${tech.is_active ? techSort.rowClass(ti) : ''}`}>
              <div className="flex items-center gap-2 min-w-0">
                {tech.is_active ? (
                  <>
                    <DragHandle {...techSort.handleProps(ti)} title={t.sv_drag} />
                    <OrderArrows onUp={techSort.up(ti)} onDown={techSort.down(ti)} />
                  </>
                ) : <span className="w-10 shrink-0" />}
                <TechPhoto tech={tech} onChanged={refreshTechs} />
                <div className="min-w-0">
                  <Link to={`/admin/techs/${tech.id}`} className="font-semibold text-gray-900 hover:text-pink-700 hover:underline">{tech.name}</Link>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="text-xs font-semibold text-pink-700 bg-pink-50 px-2 py-0.5 rounded-full">{(tech.commission_pct * 100).toFixed(1)}% {t.staff_commissionBadge}</span>
                    {tech.is_active
                      ? <span className="text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded-full">{t.staff_activeBadge}</span>
                      : <span className="text-xs font-medium text-gray-600 bg-gray-100 px-2 py-0.5 rounded-full">{t.ar_archived}</span>}
                    {!usersLoading && !usersError && (
                      users.some(u => u.tech_id === tech.id)
                        ? <Link to="/admin/logins" className="text-xs text-gray-500 hover:text-pink-700 hover:underline">{t.st_hasLogin}</Link>
                        : <Link to="/admin/logins" className="text-xs text-gray-400 hover:text-pink-700 hover:underline">{t.st_noLogin}</Link>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                <Link to={`/admin/techs/${tech.id}`} title={t.st_servicesHoursT}
                  className="flex items-center gap-1.5 text-sm text-pink-700 border border-pink-200 bg-pink-50 px-3 py-1.5 rounded-lg hover:bg-pink-100">
                  <Scissors size={13} /> {t.st_servicesHours}
                </Link>
                <button onClick={() => startEdit(tech)} disabled={editingId !== null} className="flex items-center gap-1.5 text-sm text-gray-600 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed">
                  <Edit2 size={13} /> {t.techs_edit}
                </button>
                <Switch on={tech.is_active} disabled={editingId !== null}
                  title={tech.is_active ? t.ar_archive : t.ar_restoreT}
                  onChange={next => (next ? restore(tech) : setArchiving(tech))} />
              </div>
            </div>
          )
        ))}
      </div>

      {archiving && (
        <ArchiveTechDialog tech={archiving} onClose={() => setArchiving(null)}
          onDone={async () => { setArchiving(null); await refreshTechs() }} />
      )}
      <div className="mt-8 mb-6"><CommissionBasisInstant /></div>
      <p className="text-xs text-gray-500 text-center -mt-6">
        {t.st_loginsMoved} <Link to="/admin/logins" className="text-pink-600 hover:underline">{t.ad_linkLogins}</Link>
      </p>
      </>}

      {/* ── Logins ────────────────────────────────────────────────────────── */}
      {section === 'logins' && (
      <div>
        <div className="flex items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{t.ad_linkLogins}</h1>
            <p className="text-sm text-gray-500">{t.staff_loginsSubtitle}</p>
          </div>
          <button
            onClick={() => { setShowAddLogin(true); setLoginError(''); setLoginDraft({ ...EMPTY_LOGIN, mode: inviteReady ? 'invite' : 'password' }) }}
            disabled={showAddLogin}
            className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <UserPlus size={15} /> {t.staff_addLogin}
          </button>
        </div>

        {/* Add Login Form */}
        {showAddLogin && (
          <form onSubmit={handleCreateLogin} className="bg-white rounded-xl border-2 border-pink-300 p-5 mb-4">
            <p className="text-xs font-semibold text-pink-600 uppercase tracking-wide mb-4">{t.staff_newLogin}</p>
            <div className="flex flex-col sm:flex-row gap-2 mb-4">
              {[['invite', t.inv_modeInvite, t.inv_modeInviteH], ['password', t.inv_modePassword, t.inv_modePasswordH]].map(([value, label, hint]) => {
                const off = value === 'invite' && !inviteReady
                return (
                  <label key={value} className={`flex-1 flex items-start gap-2.5 p-3 rounded-lg border ${off ? 'opacity-50 cursor-not-allowed border-gray-200' : 'cursor-pointer'} ${loginDraft.mode === value && !off ? 'border-pink-400 bg-pink-50' : 'border-gray-200'}`}>
                    <input type="radio" name="login-mode" disabled={off} checked={loginDraft.mode === value} onChange={() => setLoginDraft(d => ({ ...d, mode: value }))} className="mt-0.5 accent-pink-600" />
                    <span>
                      <span className="block text-sm font-medium text-gray-800">{label}</span>
                      <span className="block text-xs text-gray-500">{off ? t.inv_unavailable : hint}</span>
                    </span>
                  </label>
                )
              })}
            </div>
            <div className="flex flex-col gap-3 mb-4">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_fullName} *</label>
                <input
                  required autoFocus
                  value={loginDraft.name}
                  onChange={e => setLoginDraft(d => ({ ...d, name: nameCase(e.target.value) }))}
                  placeholder="e.g. Amy Nguyen"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.login_email} *</label>
                <input
                  required type="email"
                  value={loginDraft.email}
                  onChange={e => setLoginDraft(d => ({ ...d, email: emailCase(e.target.value) }))}
                  placeholder="e.g. amy@salon.com"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                {loginDraft.mode === 'invite' && <p className="text-xs text-gray-400 mt-1">{t.inv_emailHint}</p>}
              </div>
              {loginDraft.mode === 'password' && <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_passwordLabel} *</label>
                <div className="relative">
                  <input
                    required
                    type={showPassword ? 'text' : 'password'}
                    minLength={6}
                    value={loginDraft.password}
                    onChange={e => setLoginDraft(d => ({ ...d, password: e.target.value }))}
                    placeholder={t.staff_minChars}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  <button type="button" onClick={() => setShowPassword(p => !p)} className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600">
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <p className="text-xs text-amber-700 mt-1">{t.inv_passwordWarn}</p>
              </div>}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_roleLabel} *</label>
                <div className="flex flex-col gap-2">
                  {ROLES.map(r => (
                    <label key={r.value} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${loginDraft.role === r.value ? 'border-pink-400 bg-pink-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                      <input
                        type="radio" name="role" value={r.value}
                        checked={loginDraft.role === r.value}
                        onChange={() => setLoginDraft(d => ({ ...d, role: r.value }))}
                        className="mt-0.5 accent-pink-600"
                      />
                      <div>
                        <p className="text-sm font-medium text-gray-800">{t['role_' + r.value] ?? r.label}</p>
                        <p className="text-xs text-gray-500">{t['roleD_' + r.value] ?? r.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
              {(
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_linkTech}</label>
                  <SearchableSelect
                    value={loginDraft.techId}
                    onChange={val => setLoginDraft(d => ({ ...d, techId: val }))}
                    options={techs.filter(t => t.is_active).map(t => ({ id: t.id, label: t.name }))}
                    placeholder="— None —"
                    className="w-full"
                  />
                  <p className="text-xs text-gray-400 mt-1">{t.staff_linkTechHint}</p>
                </div>
              )}
            </div>
            {loginError && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{loginError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowAddLogin(false)} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.staff_cancel}</button>
              <button type="submit" disabled={loginSaving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
                {loginSaving ? t.staff_creating : loginDraft.mode === 'invite' ? t.inv_sendInvite : t.staff_createLogin}
              </button>
            </div>
          </form>
        )}

        {/* Invites not accepted yet */}
        {invites.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.inv_pending}</p>
            <div className="flex flex-col gap-2">
              {invites.map(inv => (
                <div key={inv.id} className="bg-amber-50/60 rounded-xl border border-amber-200 px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{inv.name} <span className="text-xs font-normal text-gray-500">· {t['role_' + inv.role] ?? inv.role}</span></p>
                    <p className="text-xs text-gray-500 truncate">{inv.email}</p>
                    <p className={`text-[11px] ${inv.expired ? 'text-red-600 font-medium' : 'text-amber-700'}`}>
                      {inv.expired ? t.inv_expired : fill(t.inv_expires, { date: new Date(inv.expiresAt).toLocaleDateString() })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" disabled={inviteBusy === inv.id || !inviteReady} onClick={() => resendInvite(inv)}
                      className="text-sm border border-gray-300 bg-white text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-50">{t.inv_resend}</button>
                    <button type="button" disabled={inviteBusy === inv.id} onClick={() => cancelInvite(inv)}
                      className="text-sm text-red-600 hover:underline disabled:opacity-50">{t.inv_cancel}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* User list */}
        {usersLoading ? (
          <div className="text-center py-6 text-sm text-gray-400">{t.staff_loadingLogins}</div>
        ) : usersError ? (
          <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {usersError} <button type="button" onClick={fetchUsers} className="underline font-medium ml-1">Retry</button>
          </div>
        ) : users.length === 0 ? (
          <div className="text-center py-6 text-sm text-gray-400">{t.staff_noLogins}</div>
        ) : (
          <div className="flex flex-col gap-2">
            {users.map(u => (
              <div key={u.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-5 py-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center shrink-0 ${u.is_active === false ? 'opacity-50' : ''}`}>
                      <span className="text-sm font-bold text-gray-600">{(u.name || u.email).charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="min-w-0">
                      <p className={`font-medium truncate ${u.is_active === false ? 'text-gray-400' : 'text-gray-900'}`}>{u.name}{u.is_active === false && <span className="ml-2 text-[11px] font-semibold text-red-700 bg-red-50 rounded-full px-2 py-0.5">{t.st_inactive}</span>}</p>
                      <p className="text-xs text-gray-400 truncate">{u.email}</p>
                      {u.tech_id && (
                        <p className="text-[11px] text-pink-700 truncate">{t.st_techProfile}{' '}
                          {techs.some(x => x.id === u.tech_id)
                            ? <Link to={`/admin/techs/${u.tech_id}`} className="underline hover:text-pink-900">{techs.find(x => x.id === u.tech_id).name}</Link>
                            : '—'}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {/* The role badge opens the same editor as the Access button, so changing a role is where people look */}
                    <button type="button" onClick={() => accessFor === u.id ? setAccessFor(null) : openAccess(u)} title={t.st_accessT}
                      className={`inline-flex items-center gap-1 text-xs font-semibold pl-2 pr-1.5 py-0.5 rounded-full hover:ring-2 hover:ring-pink-200 ${ROLE_COLORS[u.role] ?? 'bg-gray-100 text-gray-600'}`}>
                      {t['role_' + u.role] ?? ROLES.find(r => r.value === u.role)?.label ?? u.role}
                      <ChevronDown size={12} />
                    </button>
                    <button
                      onClick={() => accessFor === u.id ? setAccessFor(null) : openAccess(u)}
                      className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg border transition-colors ${accessFor === u.id ? 'border-pink-300 text-pink-700 bg-pink-50' : 'border-gray-200 text-gray-600 hover:border-pink-300 hover:text-pink-700'}`}
                      title={t.st_accessT}
                    >
                      <ShieldCheck size={13} /> {t.st_access}
                    </button>
                    <button
                      onClick={() => { setAccessFor(null); pwUserId === u.id ? closePwForm() : openPwForm(u) }}
                      className={`p-1.5 rounded-lg transition-colors ${pwUserId === u.id ? 'text-pink-600 bg-pink-50' : 'text-gray-300 hover:text-pink-500 hover:bg-pink-50'}`}
                      title={t.st_changePw}
                    >
                      <KeyRound size={14} />
                    </button>
                    <button
                      onClick={() => handleDeleteLogin(u.id, u.name)}
                      className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg"
                      title={t.st_removeLogin}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {accessFor === u.id && (
                  <div className="border-t border-pink-100 bg-pink-50 px-5 py-4">
                    <p className="text-xs font-semibold text-pink-700 uppercase tracking-wide mb-3">{t.st_access} — {u.name}</p>
                    {u.id === currentUser?.id ? (
                      <p className="text-sm text-gray-600 mb-3">{t.st_ownRole}</p>
                    ) : (
                      <div className="flex flex-col gap-2 mb-3">
                        {ROLES.map(r => (
                          <label key={r.value} className={`flex items-start gap-3 p-3 rounded-lg border bg-white cursor-pointer transition-colors ${accessDraft.role === r.value ? 'border-pink-400 ring-1 ring-pink-400' : 'border-gray-200 hover:bg-gray-50'}`}>
                            <input type="radio" name={`role-${u.id}`} value={r.value} checked={accessDraft.role === r.value}
                              onChange={() => setAccessDraft(d => ({ ...d, role: r.value }))} className="mt-0.5 accent-pink-600" />
                            <div>
                              <p className="text-sm font-medium text-gray-800">{t['role_' + r.value] ?? r.label}</p>
                              <p className="text-xs text-gray-500">{t['roleD_' + r.value] ?? r.desc}</p>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                    {u.id !== currentUser?.id && (
                      <div className="mb-4 rounded-lg border border-gray-200 bg-white p-3">
                        <p className="text-sm font-medium text-gray-800">{t.st_statusTitle}: <span className={u.is_active === false ? 'text-red-700' : 'text-green-700'}>{u.is_active === false ? t.st_inactive : t.st_active}</span></p>
                        <p className="text-xs text-gray-500 mt-0.5 mb-2">{u.is_active === false ? t.st_reactivateD : t.st_deactivateD}</p>
                        <button type="button" disabled={statusBusy} onClick={() => setLoginActive(u, u.is_active === false)}
                          className={`rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50 ${u.is_active === false ? 'bg-green-600 text-white hover:bg-green-700' : 'border border-red-300 text-red-700 hover:bg-red-50'}`}>
                          {u.is_active === false ? t.st_reactivate : t.st_deactivate}
                        </button>
                      </div>
                    )}
                    <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_linkTech}</label>
                    <SearchableSelect
                      value={accessDraft.techId}
                      onChange={val => setAccessDraft(d => ({ ...d, techId: val }))}
                      options={[{ id: '', label: t.st_none }, ...techs.filter(x => x.is_active).map(x => ({ id: x.id, label: x.name }))]}
                      placeholder={t.st_none}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-400 mt-1">{t.st_linkHint}</p>
                    {accessError && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mt-3">{accessError}</p>}
                    <div className="flex gap-2 mt-3">
                      <button type="button" onClick={() => setAccessFor(null)} className="flex-1 border border-gray-300 bg-white text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.staff_cancel}</button>
                      <button type="button" disabled={accessSaving} onClick={() => saveAccess(u)}
                        className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
                        {accessSaving ? t.loading : t.staff_saveChanges}
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-2">{t.st_nextOpen}</p>
                  </div>
                )}

                {pwUserId === u.id && (
                  <form onSubmit={handlePasswordReset} className="border-t border-pink-100 bg-pink-50 px-5 py-4">
                    <p className="text-xs font-semibold text-pink-700 uppercase tracking-wide mb-3">
                      {isSelf ? t.staff_changePassword : `${t.staff_resetPasswordFor} — ${u.name}`}
                    </p>
                    {!isSelf && (
                      <div className="mb-3">
                        <p className="text-sm text-gray-700 mb-2">{fill(t.rs_explain, { email: u.email || '—' })}</p>
                        <div className="flex gap-2 flex-wrap">
                          <button type="button" disabled={resetSending || !u.email || inviteReady === false} onClick={() => sendResetLink(u)}
                            className="flex items-center gap-2 bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
                            {resetSending && <Loader2 size={14} className="animate-spin" />} {t.rs_send}
                          </button>
                          <button type="button" onClick={closePwForm} className="border border-gray-300 bg-white text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">{t.staff_cancel}</button>
                        </div>
                        {inviteReady === false && <p className="text-xs text-amber-700 mt-2">{t.rs_unavailable}</p>}
                        {pwError && !pwManual && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mt-2">{pwError}</p>}
                        <button type="button" onClick={() => setPwManual(m => !m)} className="text-xs text-gray-500 hover:text-gray-700 underline mt-3">
                          {pwManual ? t.rs_hideManual : t.rs_showManual}
                        </button>
                      </div>
                    )}
                    {(isSelf || pwManual) && <>
                    <div className="flex flex-col gap-2.5">
                      {isSelf && (
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_currentPassword}</label>
                          <div className="relative">
                            <input
                              type={pwShowCur ? 'text' : 'password'}
                              autoFocus
                              value={pwCurrent}
                              onChange={e => { setPwCurrent(e.target.value); setPwError('') }}
                              placeholder={t.staff_currentPwHint}
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
                            />
                            <button type="button" onClick={() => setPwShowCur(v => !v)} className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600">
                              {pwShowCur ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          </div>
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_newPassword}</label>
                        <div className="relative">
                          <input
                            type={pwShowNew ? 'text' : 'password'}
                            autoFocus={!isSelf}
                            value={pwNew}
                            onChange={e => { setPwNew(e.target.value); setPwError('') }}
                            placeholder={t.staff_minChars}
                            className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
                          />
                          <button type="button" onClick={() => setPwShowNew(v => !v)} className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600">
                            {pwShowNew ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">{t.staff_confirmPassword}</label>
                        <div className="relative">
                          <input
                            type={pwShowCon ? 'text' : 'password'}
                            value={pwConfirm}
                            onChange={e => { setPwConfirm(e.target.value); setPwError('') }}
                            placeholder={t.staff_confirmPwHint}
                            className="w-full border border-gray-300 rounded-lg px-3 py-2 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 bg-white"
                          />
                          <button type="button" onClick={() => setPwShowCon(v => !v)} className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600">
                            {pwShowCon ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>
                      </div>
                    </div>
                    {pwError   && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 mt-2">{pwError}</p>}
                    {pwSuccess && <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-2">{t.staff_pwUpdated}</p>}
                    <div className="flex gap-2 mt-3">
                      <button type="button" onClick={closePwForm} className="flex-1 border border-gray-300 bg-white text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.staff_cancel}</button>
                      <button type="submit" disabled={pwSaving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
                        {pwSaving ? t.loading : t.staff_updatePassword}
                      </button>
                    </div>
                    </>}
                    {!isSelf && (
                      <div className="border-t border-pink-200 mt-4 pt-4">
                        <button
                          type="button"
                          onClick={() => { closePwForm(); handleDeleteLogin(u.id, u.name) }}
                          className="w-full flex items-center justify-center gap-2 text-sm text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg py-2"
                        >
                          <Trash2 size={14} /> {t.staff_removeLogin}
                        </button>
                      </div>
                    )}
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
        <SecurityOptions />
      </div>
      )}
    </div>
  )
}
