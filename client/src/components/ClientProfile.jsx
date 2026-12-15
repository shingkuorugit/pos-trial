import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronDown, ChevronUp, Check } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt, formatPhone } from '../utils/calculations.js'
import PhoneField from './PhoneField.jsx'
import { formatMinutes, utcToSalon } from '../utils/schedule.mjs'
import { formatDate, formatClientId } from '../utils/clientFormat.js'
import { useLoyaltyOn } from '../hooks/useLoyalty.js'
import { useAuth } from '../context/AuthContext'
import { isFrontDesk } from '../utils/roles.js'
import { useContactHidden } from '../hooks/useSecurity.js'
import { maskPhone, maskEmailAddress } from '../utils/security.mjs'
import { INVITE_DEFAULTS } from '../utils/clientMail.mjs'
import { emailCase } from '../utils/textCase.mjs'

// The client profile window: contact + notes (editable), appointments, favourite techs, marketing
// consent, online account and past visits. Used by Clients (click a client) and, through
// ClientProfile, by the Calendar's appointment details and the checkout's In progress cards.

function VisitDetail({ clientId, date }) {
  const [slips, setSlips] = useState([])
  const { t } = useLanguage()

  useEffect(() => {
    db.getSlipsByClientAndDate(clientId, date).then(setSlips)
  }, [clientId, date])

  if (slips.length === 0) {
    return <p className="text-xs text-gray-400 py-1">{t.clients_noSlipRecord}</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {slips.map(slip => (
        <div key={slip.id}>
          {slip.line_items?.map(li => (
            <div key={li.id} className="flex items-center justify-between text-xs py-0.5">
              <span className="text-gray-700">
                {li.serviceName}
                <span className="text-gray-400 ml-1.5">· {li.techName}</span>
              </span>
              <span className="text-gray-600 shrink-0 ml-3">{fmt(li.price)}</span>
            </div>
          ))}
          {slip.discount_amount > 0 && (
            <div className="flex justify-between text-xs text-green-700 mt-0.5">
              <span>Discount ({slip.discount_reason || ''})</span>
              <span>-{fmt(slip.discount_amount)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-semibold text-gray-800 border-t border-pink-100 mt-1.5 pt-1.5">
            <span>Total</span>
            <span>{fmt(slip.total)}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Client's online "My Appointments" account (migration 031). There's no email
 * reset yet, so a client who forgot their password calls the salon; staff
 * check it's them and reset it here. They then create a new password from
 * their next booking, or from Manage booking with a booking ID.
 */
function OnlineAccount({ clientId, email = '', isOwner = false, verified = false }) {
  const [state, setState] = useState({ loading: true, createdAt: null, unavailable: false })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [inviting, setInviting] = useState(false)
  const [verifying, setVerifying] = useState(false)

  // Owner only: email the account's address a one-tap "verify my email" link
  async function sendVerify() {
    if (!window.confirm('Email a verification link to this client? They just tap it to verify their email.')) return
    setVerifying(true); setMsg('')
    try {
      const r = await db.clientMail('verify-link', { clientId })
      setMsg(`Verification link sent to ${r.sentTo}. They just need to tap it (works for 24 hours).`)
    } catch (err) {
      setMsg(err.message)
    } finally {
      setVerifying(false)
    }
  }

  // Owner only: email this client a one-time link to create their online account (same email as
  // Clients → Email clients → invite). The server re-checks everything; a skipped client = not eligible.
  async function sendInvite() {
    if (!window.confirm(`Send a sign-up invite to ${email}?`)) return
    setInviting(true); setMsg('')
    try {
      const { campaignId } = await db.clientMail('start', { kind: 'invite', ...INVITE_DEFAULTS, plannedCount: 1 })
      const r = await db.clientMail('send', { campaignId, clientIds: [clientId] })
      setMsg(r.sent > 0
        ? `Invite sent to ${email}. The link works for 30 days.`
        : "The invite wasn't sent: the email may be invalid, already used as another login, or the client unsubscribed.")
    } catch (err) {
      setMsg(err.message)
    } finally {
      setInviting(false)
    }
  }

  useEffect(() => {
    let alive = true
    db.getClientAccount(clientId)
      .then(createdAt => alive && setState({ loading: false, createdAt, unavailable: false }))
      .catch(() => alive && setState({ loading: false, createdAt: null, unavailable: true }))
    return () => { alive = false }
  }, [clientId])

  async function reset() {
    setBusy(true); setMsg('')
    try {
      await db.resetClientAccount(clientId)
      setState(s => ({ ...s, createdAt: null })); setConfirming(false)
      setMsg('Login reset. The client can create a new password from their next booking, or from Manage booking using a booking ID.')
    } catch (err) {
      setMsg(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (state.loading || state.unavailable) return null
  return (
    <div className="text-sm border border-gray-200 rounded-xl p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-medium text-gray-800">Online account</p>
          <p className="text-xs text-gray-500 mt-0.5">
            {state.createdAt ? `Created ${formatDate(state.createdAt.slice(0, 10))}` : 'No online account'}
          </p>
          {state.createdAt && <p className={`text-xs mt-0.5 font-medium ${verified ? 'text-green-700' : 'text-amber-700'}`}>{verified ? 'Email verified' : 'Email not verified'}</p>}
        </div>
        {!state.createdAt && isOwner && email && (
          <button onClick={sendInvite} disabled={inviting} className="text-xs font-semibold text-pink-600 border border-pink-200 rounded-lg px-2.5 py-1.5 hover:bg-pink-50 disabled:opacity-60">
            {inviting ? 'Sending…' : 'Send sign-up invite'}
          </button>
        )}
        {state.createdAt && !verified && isOwner && (
          <button onClick={sendVerify} disabled={verifying} className="text-xs font-semibold text-pink-600 border border-pink-200 rounded-lg px-2.5 py-1.5 hover:bg-pink-50 disabled:opacity-60">
            {verifying ? 'Sending…' : 'Verify email'}
          </button>
        )}
        {state.createdAt && !confirming && (
          <button onClick={() => setConfirming(true)} className="text-xs font-semibold text-red-600 border border-red-200 rounded-lg px-2.5 py-1.5 hover:bg-red-50">
            Reset login
          </button>
        )}
      </div>
      {confirming && (
        <div className="mt-3 bg-red-50 rounded-lg p-3">
          <p className="text-xs text-red-800">Only do this after confirming it's really the client (e.g. they called from their phone number). Their password stops working and they'll make a new one.</p>
          <div className="flex gap-2 mt-2">
            <button onClick={() => setConfirming(false)} className="flex-1 bg-white border border-gray-300 rounded-lg py-1.5 text-xs font-medium text-gray-700">Keep</button>
            <button onClick={reset} disabled={busy} className="flex-1 bg-red-600 text-white rounded-lg py-1.5 text-xs font-semibold hover:bg-red-700 disabled:opacity-60">
              {busy ? 'Resetting…' : 'Yes, reset login'}
            </button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs text-gray-600 mt-2">{msg}</p>}
    </div>
  )
}

/**
 * Set by the client on "My Appointments" (migration 032): favourite techs and
 * marketing consent. Staff can record consent given in person (CASL keeps
 * when + where).
 */
const MAX_FAVOURITE_TECHS = 3

function ClientChoices({ client, onUpdated }) {
  const [techs, setTechs] = useState([])
  const [favBusy, setFavBusy] = useState(false)
  const [favError, setFavError] = useState('')
  const [optIn, setOptIn] = useState(!!client.marketing_opt_in)
  const [consentAt, setConsentAt] = useState(client.marketing_consent_at ?? null)
  const [source, setSource] = useState(client.marketing_consent_source ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { db.getTechs().then(ts => setTechs(ts.filter(t => t.is_active))).catch(() => {}) }, [])
  if (client.marketing_opt_in === undefined) return null // migration 032 not run yet

  // The parent (ClientDetail) owns the up-to-date client record; onUpdated
  // feeds a save straight back into it, so favIds always reflects what's saved.
  const favIds = client.preferred_tech_ids ?? []

  async function toggleFav(techId) {
    const has = favIds.includes(techId)
    if (!has && favIds.length >= MAX_FAVOURITE_TECHS) {
      setFavError(`Up to ${MAX_FAVOURITE_TECHS} favourites.`)
      return
    }
    const next = has ? favIds.filter(id => id !== techId) : [...favIds, techId]
    setFavBusy(true); setFavError('')
    try {
      await db.setPreferredTechs(client.id, next)
      onUpdated?.({ preferred_tech_ids: next })
    } catch (err) {
      setFavError(err.message)
    } finally {
      setFavBusy(false)
    }
  }

  async function toggle(next) {
    setBusy(true); setError('')
    try {
      const r = await db.setMarketingConsent(client.id, next)
      setOptIn(next); setConsentAt(r.marketing_consent_at); setSource(r.marketing_consent_source)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-sm border border-gray-200 rounded-xl p-3 flex flex-col gap-2.5">
      <div>
        <p className="font-medium text-gray-800">Favourite techs</p>
        <p className="text-xs text-gray-400 mt-0.5 mb-1.5">Shown first when the client books online. Up to {MAX_FAVOURITE_TECHS}.</p>
        {techs.length === 0 ? (
          <p className="text-xs text-gray-400">No active techs.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {techs.map(t => {
              const on = favIds.includes(t.id)
              return (
                <button key={t.id} type="button" disabled={favBusy} onClick={() => toggleFav(t.id)} aria-pressed={on}
                  className={`rounded-full px-3 py-1 text-xs border disabled:opacity-50 ${on ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-pink-300'}`}>
                  {t.name}
                </button>
              )
            })}
          </div>
        )}
        {favError && <p className="text-xs text-red-600 mt-1">{favError}</p>}
      </div>
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" className="w-4 h-4 mt-0.5 accent-pink-600" checked={optIn} disabled={busy} onChange={e => toggle(e.target.checked)} />
        <span>
          <span className="font-medium text-gray-800">Offers & news by email</span>
          <span className="block text-xs text-gray-500">
            {consentAt
              ? `${optIn ? 'Agreed' : 'Turned off'} ${formatDate(consentAt.slice(0, 10))} · ${source === 'staff' ? 'by staff, in person' : source === 'unsubscribe' ? 'unsubscribed from an email link' : 'by the client online'}`
              : 'Not asked yet. Only tick this if the client said yes.'}
          </span>
        </span>
      </label>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}

/** Small green tag: this client's online-account email was verified (migration 046). */
export function VerifiedEmail() {
  const { t } = useLanguage()
  return <span className="inline-flex items-center gap-1 text-sm font-semibold text-green-700"><Check size={14} /> {t.clients_verifiedEmail}</span>
}

export function ClientDetail({ client: initialClient, onClose, onSaved }) {
  const loyaltyOn = useLoyaltyOn()
  const [expandedDate, setExpandedDate] = useState(null)
  const [client, setClient] = useState(initialClient)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ phone: client.phone ?? '', email: client.email ?? '', notes: client.notes ?? '' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const { t } = useLanguage()
  const { role } = useAuth()
  const isOwner = role === 'owner'
  const hide = useContactHidden() // owner switch: front desk and techs see masked phone / email
  // Phone / email already on file are locked (migration 045): blank = anyone may add; filled = owner
  // only, behind "Change"; an email with an online account = nobody (Reset login first).
  const [hasAccount, setHasAccount] = useState(false)
  const [verified, setVerified] = useState(false)
  const [unlocked, setUnlocked] = useState({ phone: false, email: false })
  useEffect(() => {
    let alive = true
    db.getClientAccount(client.id).then(a => { if (alive) setHasAccount(!!a) }).catch(() => {})
    db.getVerifiedClientIds().then(ids => { if (alive) setVerified(ids.includes(client.id)) })
    return () => { alive = false }
  }, [client.id])

  const visitDates = client.visit_dates ?? (client.last_visit_date ? [client.last_visit_date] : [])

  function toggleDate(date) {
    setExpandedDate(prev => prev === date ? null : date)
  }

  function startEdit() {
    setForm({ phone: client.phone ?? '', email: client.email ?? '', notes: client.notes ?? '' })
    setSaveError('')
    setUnlocked({ phone: false, email: false })
    setEditing(true)
  }

  function applyLocal(patch) {
    setClient(c => ({ ...c, ...patch }))
    onSaved?.(patch)
  }

  async function saveInfo(e) {
    e.preventDefault()
    setSaving(true); setSaveError('')
    const patch = { notes: form.notes.trim() || null }
    // Only send phone / email when they were blank or the owner pressed Change
    if (!client.phone || unlocked.phone) patch.phone = form.phone.trim() || null
    if (!client.email || unlocked.email) patch.email = form.email.trim() || null
    if (patch.email && patch.email !== client.email && client.email && !window.confirm('Change this email? Their offers & news consent will be switched off, because they agreed for the old address.')) {
      setSaving(false); return
    }
    if (client.marketing_opt_in !== undefined && patch.email !== undefined && patch.email !== (client.email ?? null) && client.email) patch.marketing_opt_in = false
    try {
      await db.updateClient(client.id, patch, client.email)
      applyLocal(patch)
      setEditing(false)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/30 z-[60] flex items-end md:items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between p-6 pb-4 shrink-0">
          <div>
            <h2 className="text-xl font-bold text-gray-900">{client.name}</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              ID {formatClientId(client.client_id_number)} · {client.visit_count || 0} visits
            </p>
            {loyaltyOn && (client.referral_credits || 0) > 0 && (
              <p className="text-sm text-green-700 font-medium mt-0.5">{client.referral_credits} {client.referral_credits !== 1 ? t.clients_loyaltyP : t.clients_loyalty}</p>
            )}
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg shrink-0">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-6 pb-6 flex flex-col gap-5">
          {editing ? (
            <form onSubmit={saveInfo} className="flex flex-col gap-3 text-sm bg-gray-50 border border-gray-200 rounded-xl p-3">
              {!hide && <>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_phone}</label>
                <PhoneField value={form.phone} onChange={v => setForm(f => ({ ...f, phone: v }))}
                  disabled={!!client.phone && !unlocked.phone}
                  className="w-full border border-gray-300 rounded-lg text-sm bg-white" />
                {client.phone && !unlocked.phone && (
                  <p className="text-xs text-gray-500 mt-1">
                    {isOwner
                      ? <>Locked once saved. <button type="button" onClick={() => setUnlocked(u => ({ ...u, phone: true }))} className="font-semibold text-pink-600 hover:underline">Change</button></>
                      : 'Locked once saved. Ask the owner to change it.'}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_email}</label>
                <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: emailCase(e.target.value) }))}
                  disabled={!!client.email && !unlocked.email}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500 disabled:bg-gray-100 disabled:text-gray-500" />
                {client.email && !unlocked.email && (
                  <p className="text-xs text-gray-500 mt-1">
                    {hasAccount
                      ? 'This client has an online account, so their email is their login and cannot be changed here. Use Reset login below first.'
                      : isFrontDesk(role)
                        ? <>Wrong or temporary address? <button type="button" onClick={() => setUnlocked(u => ({ ...u, email: true }))} className="font-semibold text-pink-600 hover:underline">Change email</button> (switches off their offers & news consent)</>
                        : 'Locked once saved. Ask the front desk to change it.'}
                  </p>
                )}
              </div>
              </>}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_notes}</label>
                <textarea rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              </div>
              {saveError && <p className="text-xs text-red-600">{saveError}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditing(false)} disabled={saving}
                  className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-1.5 text-sm hover:bg-white disabled:opacity-50">{t.clients_cancel}</button>
                <button type="submit" disabled={saving}
                  className="flex-1 bg-pink-600 text-white rounded-lg py-1.5 text-sm font-medium hover:bg-pink-700 disabled:opacity-60">
                  {saving ? '…' : t.clients_save}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Contact</span>
                <button onClick={startEdit} className="text-xs font-semibold text-pink-600 hover:underline">{t.clients_edit}</button>
              </div>
              {client.phone && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">{t.clients_phone}</span>
                  <span className="text-gray-800">{hide ? maskPhone(client.phone) : formatPhone(client.phone)}</span>
                </div>
              )}
              {client.email && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">{t.clients_email}</span>
                  <span className="text-gray-800 min-w-0">
                    <span className="break-all">{hide ? maskEmailAddress(client.email) : client.email}</span>
                    {verified && <span className="block"><VerifiedEmail /></span>}
                  </span>
                </div>
              )}
              {/^\d{2}-\d{2}$/.test(client.birthday ?? '') && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">Birthday</span>
                  <span className="text-gray-800">{new Date(2000, Number(client.birthday.slice(0, 2)) - 1, Number(client.birthday.slice(3))).toLocaleDateString('en-CA', { month: 'long', day: 'numeric' })}</span>
                </div>
              )}
              {client.notes && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">{t.clients_notes}</span>
                  <span className="text-gray-700 italic">{client.notes}</span>
                </div>
              )}
              {client.client_notes && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">{t.clients_clientNote}</span>
                  <span className="text-gray-700 italic whitespace-pre-line">{client.client_notes}</span>
                </div>
              )}
              {!client.phone && !client.email && !client.notes && !client.client_notes && (
                <p className="text-xs text-gray-400">No phone, email or notes on file.</p>
              )}
              {client.created_at && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-24 shrink-0">{t.clients_since}</span>
                  <span className="text-gray-500">{formatDate(client.created_at.slice(0, 10))}</span>
                </div>
              )}
            </div>
          )}

          <ClientAppointments clientId={client.id} />
          <ClientChoices client={client} onUpdated={applyLocal} />
          <OnlineAccount clientId={client.id} email={client.email ?? ''} isOwner={isOwner} verified={verified} />

          {visitDates.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                {t.clients_recentVisits}
              </h3>
              <div className="flex flex-col gap-1">
                {visitDates.map(date => {
                  const isOpen = expandedDate === date
                  return (
                    <div key={date} className="rounded-lg border border-gray-200 overflow-hidden">
                      <button
                        className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50 text-left"
                        onClick={() => toggleDate(date)}
                      >
                        <span className="text-sm font-medium text-gray-800">{formatDate(date)}</span>
                        {isOpen
                          ? <ChevronUp size={15} className="text-gray-400 shrink-0" />
                          : <ChevronDown size={15} className="text-gray-400 shrink-0" />
                        }
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-3 pt-1 border-t border-gray-100 bg-pink-50/40">
                          <VisitDetail clientId={client.id} date={date} />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {visitDates.length === 0 && (
            <p className="text-sm text-gray-400 text-center py-2">{t.clients_noVisitHistory}</p>
          )}
        </div>
      </div>
    </div>
  )
}

/** Upcoming and recent appointments, so staff can see no-shows and cancellations too. */
function ClientAppointments({ clientId }) {
  const { t } = useLanguage()
  const [list, setList] = useState(null)
  useEffect(() => {
    let alive = true
    db.getClientAppointments(clientId).then(a => { if (alive) setList(a) }).catch(() => { if (alive) setList([]) })
    return () => { alive = false }
  }, [clientId])
  if (!list || list.length === 0) return null
  const chip = s => (s === 'cancelled' || s === 'no_show' ? 'bg-red-50 text-red-700' : s === 'completed' ? 'bg-green-50 text-green-700' : 'bg-pink-50 text-pink-700')
  return (
    <div>
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.clients_appointments}</h3>
      <div className="flex flex-col gap-1">
        {list.map(a => {
          const first = a.items[0]
          const st = first ? utcToSalon(first.start_at) : null
          return (
            <div key={a.id} className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-gray-800">{st ? `${formatDate(st.date)} · ${formatMinutes(st.minutes)}` : '—'}</span>
                <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${chip(a.status)}`}>{t[`cal_status_${a.status}`] ?? a.status}</span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">{a.items.filter(i => i.active !== false).map(i => i.service_name).join(' · ')}</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Opens the profile for a client id (loads the record first). Rendered on top of everything. */
export default function ClientProfile({ clientId, onClose }) {
  const { t } = useLanguage()
  const [client, setClient] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    db.getClient(clientId).then(c => { if (!alive) return; if (c) setClient(c); else setFailed(true) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [clientId])
  return createPortal(
    client
      ? <ClientDetail client={client} onClose={onClose} />
      : (
        <div className="fixed inset-0 bg-black/30 z-[60] flex items-center justify-center p-4" onClick={onClose}>
          <div className="bg-white rounded-2xl px-6 py-5 text-sm text-gray-600" onClick={e => e.stopPropagation()}>
            {failed ? t.clients_profileFailed : t.loading}
          </div>
        </div>
      ),
    document.body,
  )
}
