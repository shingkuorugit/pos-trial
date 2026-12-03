import { useState, useEffect, useMemo, useRef } from 'react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fmt, torontoToday, formatPhone, phoneDigits } from '../utils/calculations.js'
import { Search, UserPlus, X, ChevronDown, ChevronUp, Download, Upload, AlertCircle } from 'lucide-react'
import ExportButton from '../components/ExportButton.jsx'
import { ClientTabs } from '../components/SectionTabs.jsx'
import { useLoyaltyOn } from '../hooks/useLoyalty.js'
import * as XLSX from 'xlsx'

function formatClientId(num) {
  if (!num) return '—'
  return String(num).padStart(9, '0').replace(/(\d{3})(\d{3})(\d{3})/, '$1,$2,$3')
}

function parseClientId(str) {
  const n = parseInt(String(str ?? '').replace(/[,\s]/g, ''), 10)
  return isNaN(n) || n <= 0 ? null : n
}

// ── Client-list import (external export) ──
// "Clients" export columns: Client, Gender, Age, Mobile number, Email,
// Added on, First appt., Last appt., Loyalty points balance, Loyalty tier,
// Client source, Referred by. Dates are day/month/year ("21/09/26 00:00:00").

// Accents/case ignored; first and last word must match (same rule as online booking).
function nameKey(name) {
  const w = String(name ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return w.length ? `${w[0]}|${w[w.length - 1]}` : ''
}

// The export writes mobile numbers with the country code and no "+":
// 14165550101 → 4165550101 (Canada/US); other countries keep "+".
function exportPhone(raw) {
  const d = String(raw ?? '').replace(/\D/g, '')
  if (!d) return ''
  if (d.length === 11 && d[0] === '1') return d.slice(1)
  if (d.length <= 10) return d
  return '+' + d
}

// Returns 'YYYY-MM-DD' or null. Accepts a real date cell, a sheet serial
// number, or text in day/month/year order (2- or 4-digit year).
function exportDate(v) {
  if (v === '' || v == null) return null
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (v instanceof Date) return isNaN(v) ? null : iso(v)
  if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v)
    return p ? `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` : null
  }
  const m = String(v).trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/)
  if (m) {
    const [, d, mo, y] = m
    const year = y.length === 2 ? 2000 + Number(y) : Number(y)
    if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null
    return `${year}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  const m2 = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m2 ? `${m2[1]}-${m2[2]}-${m2[3]}` : null
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
}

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
function OnlineAccount({ clientId }) {
  const [state, setState] = useState({ loading: true, createdAt: null, unavailable: false })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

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
        </div>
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

function ClientDetail({ client: initialClient, onClose, onSaved }) {
  const loyaltyOn = useLoyaltyOn()
  const [expandedDate, setExpandedDate] = useState(null)
  const [client, setClient] = useState(initialClient)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ phone: client.phone ?? '', email: client.email ?? '', notes: client.notes ?? '' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const { t } = useLanguage()

  const visitDates = client.visit_dates ?? (client.last_visit_date ? [client.last_visit_date] : [])

  function toggleDate(date) {
    setExpandedDate(prev => prev === date ? null : date)
  }

  function startEdit() {
    setForm({ phone: client.phone ?? '', email: client.email ?? '', notes: client.notes ?? '' })
    setSaveError('')
    setEditing(true)
  }

  function applyLocal(patch) {
    setClient(c => ({ ...c, ...patch }))
    onSaved?.(patch)
  }

  async function saveInfo(e) {
    e.preventDefault()
    setSaving(true); setSaveError('')
    const patch = {
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      notes: form.notes.trim() || null,
    }
    try {
      await db.updateClient(client.id, patch)
      applyLocal(patch)
      setEditing(false)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/30 z-40 flex items-end md:items-center justify-center p-4" onClick={onClose}>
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
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_phone}</label>
                <input type="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="1 416-555-0101"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_email}</label>
                <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
              </div>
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
                  <span className="text-gray-400 w-14 shrink-0">{t.clients_phone}</span>
                  <span className="text-gray-800">{formatPhone(client.phone)}</span>
                </div>
              )}
              {client.email && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-14 shrink-0">{t.clients_email}</span>
                  <span className="text-gray-800">{client.email}</span>
                </div>
              )}
              {client.notes && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-14 shrink-0">{t.clients_notes}</span>
                  <span className="text-gray-700 italic">{client.notes}</span>
                </div>
              )}
              {!client.phone && !client.email && !client.notes && (
                <p className="text-xs text-gray-400">No phone, email or notes on file.</p>
              )}
              {client.created_at && (
                <div className="flex gap-3">
                  <span className="text-gray-400 w-14 shrink-0">{t.clients_since}</span>
                  <span className="text-gray-500">{formatDate(client.created_at.slice(0, 10))}</span>
                </div>
              )}
            </div>
          )}

          <ClientChoices client={client} onUpdated={applyLocal} />
          <OnlineAccount clientId={client.id} />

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

function MergeModal({ clientA, clientB, onClose, onMerged }) {
  const { t } = useLanguage()
  const [keepId,    setKeepId]    = useState(clientA.id)
  const [nameFrom,  setNameFrom]  = useState(clientA.id)
  const [emailFrom, setEmailFrom] = useState(clientA.id)
  const [notesFrom, setNotesFrom] = useState(clientA.id)
  const [slipCounts, setSlipCounts] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    Promise.all([
      db.getSlipCountByClient(clientA.id),
      db.getSlipCountByClient(clientB.id),
    ]).then(([a, b]) => setSlipCounts({ [clientA.id]: a, [clientB.id]: b }))
  }, [clientA.id, clientB.id])

  const keeper  = keepId === clientA.id ? clientA : clientB
  const dropper = keepId === clientA.id ? clientB : clientA

  const pick = (fromId, a, b) => fromId === clientA.id ? a : b
  const mergedName  = pick(nameFrom,  clientA.name,  clientB.name)
  const mergedEmail = pick(emailFrom, clientA.email, clientB.email)
  const mergedNotes = pick(notesFrom, clientA.notes, clientB.notes)
  const totalVisits   = (clientA.visit_count      || 0) + (clientB.visit_count      || 0)
  const totalCredits  = (clientA.referral_credits || 0) + (clientB.referral_credits || 0)
  const reassigned    = slipCounts ? (slipCounts[dropper.id] ?? 0) : '…'

  async function handleConfirm() {
    setSaving(true)
    try {
      await db.mergeClients(keeper.id, dropper.id, {
        name:  mergedName,
        phone: clientA.phone,
        email: mergedEmail || null,
        notes: mergedNotes || null,
      })
      onMerged()
    } finally {
      setSaving(false)
    }
  }

  function FieldRow({ label, valA, valB, fromId, setFromId }) {
    const same = (valA || '') === (valB || '')
    if (same) return (
      <div className="flex items-center gap-3 text-sm py-2">
        <span className="w-14 text-gray-400 shrink-0">{label}</span>
        <span className="text-gray-700">{valA || <span className="text-gray-300 italic">empty</span>}</span>
      </div>
    )
    return (
      <div className="flex items-start gap-3 text-sm py-2">
        <span className="w-14 text-gray-400 shrink-0 pt-1">{label}</span>
        <div className="flex flex-col gap-1 flex-1">
          {[clientA, clientB].map(c => {
            const val = c.id === clientA.id ? valA : valB
            const active = fromId === c.id
            return (
              <label key={c.id} className={`flex items-center gap-2 cursor-pointer rounded-lg px-2 py-1.5 ${active ? 'bg-pink-50' : 'hover:bg-gray-50'}`}>
                <input type="radio" checked={active} onChange={() => setFromId(c.id)} className="accent-pink-600" />
                <span className={active ? 'text-gray-900 font-medium' : 'text-gray-400'}>
                  {val || <span className="italic">empty</span>}
                </span>
              </label>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>

        <div className="flex items-center justify-between p-5 pb-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{t.clients_mergeDuplicates}</h2>
            <p className="text-xs text-gray-500 mt-0.5">{t.clients_sharePhone} {formatPhone(clientA.phone)}</p>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto p-5 flex flex-col gap-5">

          {/* Which record's ID to keep */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.clients_keepId}</p>
            <div className="flex flex-col gap-2">
              {[clientA, clientB].map(c => (
                <label key={c.id} className={`flex items-center gap-3 cursor-pointer rounded-lg px-3 py-2.5 border ${keepId === c.id ? 'border-pink-300 bg-pink-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  <input type="radio" checked={keepId === c.id} onChange={() => setKeepId(c.id)} className="accent-pink-600" />
                  <div>
                    <p className="text-sm font-medium text-gray-900">{c.name}</p>
                    <p className="text-xs text-gray-400 font-mono">
                      {formatClientId(c.client_id_number)} · {c.visit_count || 0} visits · {slipCounts ? slipCounts[c.id] : '…'} slips
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Field-level choices */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{t.clients_chooseFields}</p>
            <div className="divide-y divide-gray-100">
              <FieldRow label="Name"  valA={clientA.name}  valB={clientB.name}  fromId={nameFrom}  setFromId={setNameFrom} />
              <FieldRow label="Email" valA={clientA.email} valB={clientB.email} fromId={emailFrom} setFromId={setEmailFrom} />
              <FieldRow label="Notes" valA={clientA.notes} valB={clientB.notes} fromId={notesFrom} setFromId={setNotesFrom} />
            </div>
          </div>

          {/* Merged result summary */}
          <div className="bg-gray-50 rounded-xl px-4 py-3 text-sm flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-0.5">{t.clients_mergedResult}</p>
            <div className="flex justify-between"><span className="text-gray-500">{t.clients_name}</span><span className="font-medium text-gray-900">{mergedName}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">{t.clients_phone}</span><span className="text-gray-700">{formatPhone(clientA.phone)}</span></div>
            {mergedEmail && <div className="flex justify-between"><span className="text-gray-500">{t.clients_email}</span><span className="text-gray-700">{mergedEmail}</span></div>}
            <div className="flex justify-between"><span className="text-gray-500">{t.clients_totalVisitsLabel}</span><span className="text-gray-700">{totalVisits}</span></div>
            {totalCredits > 0 && <div className="flex justify-between"><span className="text-gray-500">{t.clients_referralCreditLbl}</span><span className="font-medium text-green-700">{totalCredits}</span></div>}
            <div className="flex justify-between"><span className="text-gray-500">{t.clients_slipsReassigned}</span><span className="text-gray-700">{reassigned}</span></div>
          </div>
        </div>

        <div className="p-5 pt-3 border-t border-gray-100 flex gap-3 shrink-0">
          <button onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.clients_cancel}</button>
          <button onClick={handleConfirm} disabled={saving} className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700 disabled:opacity-50">
            {saving ? t.clients_merging : t.clients_confirmMerge}
          </button>
        </div>

      </div>
    </div>
  )
}

export default function Clients() {
  const { t } = useLanguage()
  const loyaltyOn = useLoyaltyOn()
  const [clients,       setClients]       = useState([])
  const [loading,       setLoading]       = useState(true)
  const [search,        setSearch]        = useState('')
  const [showAdd,       setShowAdd]       = useState(false)
  const [form,          setForm]          = useState({ name: '', phone: '', email: '', notes: '' })
  const [selected,      setSelected]      = useState(null)
  const [importStatus,  setImportStatus]  = useState(null)
  const [importLoading, setImportLoading] = useState(false)
  const [showDupes,      setShowDupes]      = useState(false)
  const [mergeTarget,    setMergeTarget]    = useState(null)
  const [expandedGroups, setExpandedGroups] = useState(new Set())
  const [sortBy,         setSortBy]         = useState('name')
  const [filterBy,       setFilterBy]       = useState(null)
  const [showImportMenu, setShowImportMenu] = useState(false)
  const fileRef = useRef(null)
  const importTypeRef = useRef('pos')

  useEffect(() => {
    db.getClients().then(data => {
      setClients(data)
      setLoading(false)
    })
  }, [])

  async function refresh() {
    const data = await db.getClients()
    setClients(data)
  }

  async function handleAdd(e) {
    e.preventDefault()
    await db.addClient({ ...form })
    setForm({ name: '', phone: '', email: '', notes: '' })
    setShowAdd(false)
    await refresh()
  }

  function downloadTemplate() {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Client ID', 'Name', 'Phone', 'Email', 'Notes'],
      ['', 'Jane Smith', '416-555-0101', 'jane@email.com', 'Prefers gel nails'],
      ['200,000,001', 'John Doe', '647-555-0202', '', 'Imported from CRM'],
    ])
    ws['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 28 }, { wch: 30 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Clients')
    XLSX.writeFile(wb, 'client_import_template.xlsx')
  }

  function pickImport(type) {
    importTypeRef.current = type
    setShowImportMenu(false)
    fileRef.current?.click()
  }

  async function handleImport(file) {
    if (!file) return
    if (importTypeRef.current === 'external') return handleClientListImport(file)
    setImportLoading(true)
    setImportStatus(null)
    try {
      const buf  = await file.arrayBuffer()
      const wb   = XLSX.read(buf, { type: 'array' })
      const ws   = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })

      // Find header row — look for a row containing "Name"
      let headerIdx = rows.findIndex(r =>
        r.some(cell => String(cell).trim().toLowerCase() === 'name')
      )
      if (headerIdx === -1) {
        setImportStatus({ error: 'Could not find a "Name" header row. Please use the template.' })
        setImportLoading(false)
        return
      }

      const headers = rows[headerIdx].map(h => String(h).trim().toLowerCase())
      const col = key => headers.indexOf(key)

      const dataRows = rows.slice(headerIdx + 1).filter(r =>
        r.some(cell => String(cell).trim() !== '')
      )

      const errors = []
      const toInsert = []
      let nextAutoId = await db.getNextClientId()

      for (const row of dataRows) {
        const name = String(row[col('name')] ?? '').trim()
        if (!name) { errors.push(`Skipped row — missing name`); continue }
        const providedId = parseClientId(row[col('client id')])
        const clientIdNumber = providedId ?? nextAutoId
        if (!providedId) nextAutoId++
        toInsert.push({
          name,
          phone:            String(row[col('phone')] ?? '').trim(),
          email:            String(row[col('email')] ?? '').trim(),
          notes:            String(row[col('notes')] ?? '').trim(),
          client_id_number: clientIdNumber,
        })
      }

      const { added, skipped, failed } = await db.bulkAddClients(toInsert)
      failed.forEach(name => errors.push(`Failed to add: ${name}`))

      await refresh()
      setImportStatus({ added, skipped, errors })
    } catch {
      setImportStatus({ error: 'Could not read the file. Make sure it is a valid .xlsx file.' })
    }
    setImportLoading(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  // "Clients" export (.xlsx or .csv, e.g. downloaded from Google Sheets).
  // Clients already in the list (same first + last name AND same phone or
  // email) are skipped, so the same export can be uploaded again safely.
  async function handleClientListImport(file) {
    setImportLoading(true)
    setImportStatus(null)
    try {
      const buf  = await file.arrayBuffer()
      // raw: keep CSV text as-is (export dates are day/month/year, which
      // automatic parsing would read as month/day). CSV is decoded as UTF-8
      // so non-Latin names (e.g. Japanese) survive.
      const isCsv = /\.csv$/i.test(file.name)
      const wb   = isCsv
        ? XLSX.read(new TextDecoder('utf-8').decode(buf), { type: 'string', raw: true }) // TextDecoder drops a UTF-8 BOM itself
        : XLSX.read(buf, { type: 'array', cellDates: true, raw: true })
      const ws   = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })

      const norm = h => String(h).trim().toLowerCase().replace(/\.$/, '')
      const headerIdx = rows.findIndex(r => {
        const h = r.map(norm)
        return h.includes('client') && (h.includes('mobile number') || h.includes('email'))
      })
      if (headerIdx === -1) {
        setImportStatus({ error: 'This doesn\'t look like a CRM client export — no "Client" and "Mobile number" columns found. Choose "POS template" for the POS sheet.' })
        setImportLoading(false)
        return
      }
      const headers = rows[headerIdx].map(norm)
      const get = (row, key) => { const i = headers.indexOf(key); return i === -1 ? '' : row[i] }
      const text = (row, key) => String(get(row, key) ?? '').trim()

      // Keys of clients already in the system (and of rows earlier in this file)
      const seen = new Set()
      const addKeys = (name, phone, email) => {
        const n = nameKey(name)
        if (!n) return
        const p = phoneDigits(phone), e = String(email ?? '').trim().toLowerCase()
        if (p) seen.add(`${n}#p${p}`)
        if (e) seen.add(`${n}#e${e}`)
        if (!p && !e) seen.add(`${n}#none`)
      }
      const isKnown = (name, phone, email) => {
        const n = nameKey(name)
        const p = phoneDigits(phone), e = email.toLowerCase()
        if (!p && !e) return seen.has(`${n}#none`)
        return (p && seen.has(`${n}#p${p}`)) || (e && seen.has(`${n}#e${e}`))
      }
      clients.forEach(c => addKeys(c.name, c.phone, c.email))

      const today = torontoToday()
      const errors = []
      const toInsert = []
      let existing = 0
      let nextAutoId = await db.getNextClientId()

      for (const row of rows.slice(headerIdx + 1)) {
        if (!row.some(cell => String(cell).trim() !== '')) continue
        const name = text(row, 'client').replace(/\s+/g, ' ')
        if (!name) { errors.push('Skipped row — missing client name'); continue }
        const phone = exportPhone(get(row, 'mobile number'))
        const email = text(row, 'email')
        if (isKnown(name, phone, email)) { existing++; continue }
        addKeys(name, phone, email)

        const added = exportDate(get(row, 'added on'))
        const first = exportDate(get(row, 'first appt'))
        const last  = exportDate(get(row, 'last appt'))
        // Optional visits column — wording varies by export, so accept a few.
        const visitsRaw = ['visits', 'total visits', 'appointments', 'total appointments', 'completed appointments', 'no. of visits', 'number of visits']
          .map(k => text(row, k)).find(v => v !== '')
        const visits = visitsRaw ? parseInt(visitsRaw.replace(/[,\s]/g, ''), 10) : NaN
        const notes = ['Imported from CRM']
        if (first) notes.push(`First appt: ${first}`)
        if (last)  notes.push(`Last appt: ${last}`)
        const extra = [
          ['Gender', text(row, 'gender')], ['Source', text(row, 'client source')],
          ['Referred by', text(row, 'referred by')], ['Loyalty tier', text(row, 'loyalty tier')],
          ['Loyalty points', text(row, 'loyalty points balance')],
        ]
        for (const [label, v] of extra) if (v && v.toLowerCase() !== 'not specified') notes.push(`${label}: ${v}`)

        toInsert.push({
          name,
          phone,
          email,
          notes: notes.join(' · '),
          client_id_number: nextAutoId++,
          ...(Number.isInteger(visits) && visits >= 0 && visits < 100000 ? { visit_count: visits } : {}),
          ...(added && added <= today ? { created_at: `${added}T12:00:00Z` } : {}),
          ...(last && last <= today ? { last_visit_date: last } : {}),
        })
      }

      const { added, skipped, failed } = await db.bulkAddClients(toInsert)
      failed.forEach(name => errors.push(`Failed to add: ${name}`))
      await refresh()
      setImportStatus({ added, skipped: 0, existing: existing + skipped, errors })
    } catch {
      setImportStatus({ error: 'Could not read the file. Download the client list from CRM (or Google Sheets) as .xlsx or .csv and try again.' })
    }
    setImportLoading(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  function handleExport() {
    const headers = ['Client ID', 'Name', 'Phone', 'Email', 'Total Visits', 'Last Visit', 'Notes']
    const rows = [...clients]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(c => [
        formatClientId(c.client_id_number),
        c.name,
        c.phone ? formatPhone(c.phone) : '',
        c.email || '',
        c.visit_count || 0,
        c.last_visit_date || '',
        c.notes || '',
      ])
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    ws['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 28 }, { wch: 13 }, { wch: 14 }, { wch: 30 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Clients')
    XLSX.writeFile(wb, `clients_${torontoToday()}.xlsx`)
  }

  const filtered = useMemo(() => {
    const cutoff = new Date(torontoToday())
    cutoff.setDate(cutoff.getDate() - 90)
    const cutoffStr = cutoff.toISOString().slice(0, 10)

    let base = [...clients]

    if (filterBy === 'hasCredits') {
      base = base.filter(c => (c.referral_credits || 0) > 0)
    } else if (filterBy === 'neverVisited') {
      base = base.filter(c => !c.visit_count)
    } else if (filterBy === 'inactive') {
      base = base.filter(c => !c.last_visit_date || c.last_visit_date < cutoffStr)
    }

    if (search.trim()) {
      const q = search.toLowerCase()
      base = base.filter(c =>
        c.name.toLowerCase().includes(q) || (c.phone || '').includes(q)
      )
    }

    if (sortBy === 'visits') {
      base.sort((a, b) => (b.visit_count || 0) - (a.visit_count || 0))
    } else if (sortBy === 'lastVisit') {
      base.sort((a, b) => {
        if (!a.last_visit_date && !b.last_visit_date) return 0
        if (!a.last_visit_date) return 1
        if (!b.last_visit_date) return -1
        return b.last_visit_date.localeCompare(a.last_visit_date)
      })
    } else if (sortBy === 'recentlyAdded') {
      base.sort((a, b) => {
        if (!a.created_at && !b.created_at) return 0
        if (!a.created_at) return 1
        if (!b.created_at) return -1
        return b.created_at.localeCompare(a.created_at)
      })
    } else {
      base.sort((a, b) => a.name.localeCompare(b.name))
    }

    return base
  }, [clients, search, sortBy, filterBy])

  // Clients sharing a phone number OR an email (online bookings with a
  // different name get their own record, so they show up here for review).
  const dupeGroups = useMemo(() => {
    const parent = new Map()
    const find = id => { while (parent.get(id) !== id) { parent.set(id, parent.get(parent.get(id))); id = parent.get(id) } return id }
    const union = (a, b) => parent.set(find(a), find(b))
    clients.forEach(c => parent.set(c.id, c.id))
    const firstWith = new Map()
    clients.forEach(c => {
      const keys = [phoneDigits(c.phone) && `p:${phoneDigits(c.phone)}`, c.email && `e:${c.email.trim().toLowerCase()}`].filter(Boolean)
      for (const k of keys) {
        if (firstWith.has(k)) union(c.id, firstWith.get(k)); else firstWith.set(k, c.id)
      }
    })
    const groups = new Map()
    clients.forEach(c => {
      const r = find(c.id)
      if (!groups.has(r)) groups.set(r, [])
      groups.get(r).push(c)
    })
    return [...groups.values()].filter(g => g.length >= 2)
  }, [clients])

  async function handleMerged() {
    setMergeTarget(null)
    await refresh()
  }

  if (loading) {
    return <div className="text-center py-16 text-sm text-gray-400">{t.loading}</div>
  }

  return (
    <div>
      <ClientTabs />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t.clients_title}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {(filterBy || search.trim()) ? `${filtered.length} of ${clients.length}` : clients.length} {t.clients_total}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap justify-end">
          <button
            onClick={downloadTemplate}
            className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            <Download size={16} /> {t.template}
          </button>
          <div className="relative">
            <button
              onClick={() => setShowImportMenu(o => !o)}
              disabled={importLoading}
              aria-haspopup="menu"
              aria-expanded={showImportMenu}
              className="flex items-center gap-2 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40"
            >
              <Upload size={16} /> {importLoading ? t.clients_importing : t.import}
              <ChevronDown size={14} className="opacity-60" />
            </button>
            {showImportMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowImportMenu(false)} />
                <div role="menu" className="absolute right-0 mt-1 w-64 bg-white border border-gray-200 rounded-lg shadow-lg z-20 py-1">
                  <button role="menuitem" onClick={() => pickImport('pos')} className="w-full text-left px-3 py-2 hover:bg-gray-50">
                    <div className="text-sm font-medium text-gray-800">{t.clients_importPos}</div>
                    <div className="text-xs text-gray-500">{t.clients_importPosHint}</div>
                  </button>
                  <button role="menuitem" onClick={() => pickImport('external')} className="w-full text-left px-3 py-2 hover:bg-gray-50">
                    <div className="text-sm font-medium text-gray-800">{t.clients_importExt}</div>
                    <div className="text-xs text-gray-500">{t.clients_importExtHint}</div>
                  </button>
                </div>
              </>
            )}
          </div>
          <ExportButton onExport={handleExport} label={t.export} disabled={clients.length === 0} />
          <button
            onClick={() => setShowAdd(o => !o)}
            className="flex items-center gap-2 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-pink-700"
          >
            <UserPlus size={16} /> {t.clients_add}
          </button>
          <input
            ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden"
            onChange={e => { handleImport(e.target.files[0]); e.target.value = '' }}
          />
        </div>
      </div>

      {importStatus && (
        <div className={`rounded-lg px-4 py-3 text-sm mb-4 flex items-start justify-between gap-3 ${importStatus.error ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
          <div>
            {importStatus.error
              ? importStatus.error
              : <><span className="font-medium">{importStatus.added} {importStatus.added !== 1 ? t.clients_addedCount : t.clients_addedCount1}</span>
                  {importStatus.skipped > 0 && (
                    <p className="text-xs mt-0.5 opacity-80">{importStatus.skipped} {t.clients_skippedDupe}</p>
                  )}
                  {importStatus.existing > 0 && (
                    <p className="text-xs mt-0.5 opacity-80">{importStatus.existing} {t.clients_skippedExisting}</p>
                  )}
                  {importStatus.errors.length > 0 && (
                    <ul className="mt-1 list-disc list-inside text-xs opacity-80">
                      {importStatus.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  )}
                </>
            }
          </div>
          <button onClick={() => setImportStatus(null)} className="shrink-0 opacity-60 hover:opacity-100"><X size={15} /></button>
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
          <h2 className="font-semibold text-gray-800 mb-4">{t.clients_newClient}</h2>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_name} *</label>
              <input
                required
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_phone}</label>
              <input
                type="tel"
                placeholder="1 416-555-0101"
                value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: formatPhone(e.target.value) }))}
                onBlur={e => {
                  const d = e.target.value.replace(/\D/g, '')
                  if (d.length === 10) setForm(f => ({ ...f, phone: formatPhone('1' + d) }))
                }}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_email}</label>
              <input
                type="email"
                value={form.email}
                onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-600 mb-1">{t.clients_notes}</label>
              <input
                value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">{t.clients_cancel}</button>
            <button type="submit" className="flex-1 bg-pink-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-pink-700">{t.clients_add}</button>
          </div>
        </form>
      )}

      <div className="relative mb-3">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          placeholder={t.clients_searchPlaceholder}
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full pl-9 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
        />
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <select
          value={sortBy}
          onChange={e => setSortBy(e.target.value)}
          className="text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 text-gray-600 bg-white focus:outline-none focus:ring-2 focus:ring-pink-500"
        >
          <option value="name">{t.clients_nameAZ}</option>
          <option value="visits">{t.clients_mostVisits}</option>
          <option value="lastVisit">{t.clients_lastVisitSort}</option>
          <option value="recentlyAdded">{t.clients_recentlyAdded}</option>
        </select>
        {[
          ...(loyaltyOn ? [['hasCredits',   t.clients_hasCredits]] : []),
          ['neverVisited', t.clients_neverVisited],
          ['inactive',     t.clients_inactive90],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilterBy(f => f === key ? null : key)}
            className={`text-sm px-3 py-1.5 rounded-lg border transition-colors ${
              filterBy === key
                ? 'bg-pink-50 border-pink-300 text-pink-700'
                : 'border-gray-200 text-gray-500 hover:bg-gray-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {dupeGroups.length > 0 && (
        <button
          onClick={() => setShowDupes(d => !d)}
          className={`mb-4 flex items-center gap-2 text-sm px-3 py-2 rounded-lg border transition-colors ${
            showDupes
              ? 'bg-orange-50 border-orange-300 text-orange-700'
              : 'border-gray-200 text-gray-500 hover:bg-gray-50'
          }`}
        >
          <AlertCircle size={15} />
          {dupeGroups.length} {dupeGroups.length > 1 ? t.clients_dupeGroupP : t.clients_dupeGroup} — {showDupes ? t.clients_backToList : t.clients_review}
        </button>
      )}

      {showDupes ? (
        <div className="flex flex-col gap-4">
          {dupeGroups.map((group, gi) => {
            const PREVIEW = 3
            const isExpanded = expandedGroups.has(gi)
            const visible = isExpanded ? group : group.slice(0, PREVIEW)
            const hiddenCount = group.length - PREVIEW
            const isLarge = group.length > 5

            return (
              <div key={gi} className="bg-white rounded-xl border border-orange-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-orange-50 border-b border-orange-100 flex flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <AlertCircle size={14} className="text-orange-500 shrink-0" />
                    <span className="text-sm font-medium text-orange-800">
                      {(() => {
                        const p = phoneDigits(group[0].phone)
                        const sharedPhone = p && group.every(c => phoneDigits(c.phone) === p)
                        return sharedPhone ? formatPhone(group[0].phone) : (group.find(c => c.email)?.email ?? formatPhone(group[0].phone))
                      })()} — {group.length} {t.clients_recordsSuffix}
                    </span>
                  </div>
                  {isLarge && (
                    <p className="text-xs text-orange-600 pl-5">
                      {t.clients_largePlaceholder}
                    </p>
                  )}
                </div>
                {visible.map((client, ci) => {
                  const recentDates = (client.visit_dates ?? []).slice(0, 1)
                  return (
                    <div key={client.id} className="flex items-center justify-between px-5 py-3 border-b border-gray-100 last:border-0">
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900">{client.name}</p>
                        <p className="text-xs text-gray-500 truncate">
                          {[client.email].filter(Boolean).join('') || t.clients_noEmail}
                        </p>
                        {client.client_id_number && (
                          <p className="text-xs text-gray-400 font-mono">{formatClientId(client.client_id_number)}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 ml-4">
                        <div className="text-right">
                          <p className="text-sm font-medium text-gray-700">{client.visit_count || 0} visits</p>
                          {recentDates[0] && <p className="text-xs text-gray-400">{t.clients_lastLabel} {formatDate(recentDates[0])}</p>}
                        </div>
                        {ci > 0 && (
                          <button
                            onClick={() => setMergeTarget({ a: group[0], b: client })}
                            className="text-xs font-medium text-orange-600 border border-orange-300 rounded-lg px-3 py-1.5 hover:bg-orange-50"
                          >
                            {t.clients_merge}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
                {hiddenCount > 0 && (
                  <button
                    onClick={() => setExpandedGroups(prev => {
                      const next = new Set(prev)
                      isExpanded ? next.delete(gi) : next.add(gi)
                      return next
                    })}
                    className="w-full px-5 py-2.5 text-xs text-orange-600 hover:bg-orange-50 border-t border-orange-100 text-left"
                  >
                    {isExpanded ? t.clients_showLess : `${t.clients_review} ${hiddenCount} ${hiddenCount > 1 ? t.clients_showMoreP : t.clients_showMore}…`}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {filtered.length === 0 ? (
            <p className="text-center py-12 text-gray-500">{t.clients_noClients}</p>
          ) : (
            filtered.map(client => {
              const recentDates = (client.visit_dates ?? []).slice(0, 3)
              return (
                <button
                  key={client.id}
                  onClick={() => setSelected(client)}
                  className="w-full flex items-center justify-between px-5 py-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 text-left"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900">{client.name}</p>
                    <p className="text-xs text-gray-500 truncate">
                      {[client.phone ? formatPhone(client.phone) : null, client.email].filter(Boolean).join(' · ') || t.clients_noContact}
                    </p>
                    {client.client_id_number && (
                      <p className="text-xs text-gray-400 font-mono">{formatClientId(client.client_id_number)}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0 ml-4">
                    <p className="text-sm font-medium text-gray-700">{client.visit_count || 0} visits</p>
                    {recentDates[0] && (
                      <p className="text-xs text-gray-400">{t.clients_lastLabel} {formatDate(recentDates[0])}</p>
                    )}
                    {loyaltyOn && (client.referral_credits || 0) > 0 && (
                      <p className="text-xs text-green-700 font-medium">{client.referral_credits} {client.referral_credits !== 1 ? t.clients_loyaltyP : t.clients_loyalty}</p>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}

      {selected && (
        <ClientDetail
          client={selected}
          onClose={() => setSelected(null)}
          onSaved={patch => {
            setSelected(c => ({ ...c, ...patch }))
            setClients(cs => cs.map(c => (c.id === selected.id ? { ...c, ...patch } : c)))
          }}
        />
      )}

      {mergeTarget && (
        <MergeModal
          clientA={mergeTarget.a}
          clientB={mergeTarget.b}
          onClose={() => setMergeTarget(null)}
          onMerged={handleMerged}
        />
      )}
    </div>
  )
}
