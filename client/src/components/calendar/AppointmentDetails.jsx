import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gift, X, Phone, Mail, Globe, Heart, Pencil, Receipt, Check, Ban, FileText, AlertCircle, AlertTriangle, MessageSquare, UserRound, Scissors, Users } from 'lucide-react'
import ClientProfile from '../ClientProfile.jsx'
import ReferrerStep from '../checkout/ReferrerStep.jsx'
import SplitGuestDialog from './SplitGuestDialog.jsx'
import { useContactHidden } from '../../hooks/useSecurity.js'
import { maskPhone, maskEmailAddress } from '../../utils/security.mjs'
import { db, hasOpenChangeRequest } from '../../lib/db.js'
import { fmt } from '../../utils/calculations.js'
import { formatMinutes, formatDateLabel, formatDuration, utcToSalon, salonToUtc, techColor } from '../../utils/schedule.mjs'
import { STATUS_STYLE, priceLabel, totalLabel, needsPrice } from '../../utils/calendar.js'
import { runningTechs } from '../../utils/inProgress.mjs'
import { torontoToday } from '../../utils/calculations.js'
import { nameCase } from '../../utils/textCase.mjs'
import { toast } from '../Toast.jsx'
import { guestOfName } from '../../utils/guestOf.mjs'

// Statuses staff can pick by hand (completed happens through Checkout)
const MANUAL_STATUSES = ['booked', 'arrived', 'started', 'no_show']

export default function AppointmentDetails({
  t, appt, techs, canEdit, isManager, isNewClient = false, onClose, onEdit, onStatus, onApprove, onDecline, onCancelAppt, onCheckout, onSetPrice,
  quickPricesFor = () => [], onChangeRequestHandled = null, hoursIssues = null, onSplit = null, onSplitService = null, onChanged = null,
}) {
  const [stage, setStage] = useState(null) // { kind: 'arrive' | 'start', time } : the Now / typed-time box
  const [renaming, setRenaming] = useState(null) // string while the name box is open
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [splitGuest, setSplitGuest] = useState(null) // the guest being split off into their own booking
  const [clientRec, setClientRec] = useState(null) // the client's profile row (its Staff notes + the notes they sent in)
  useEffect(() => {
    let alive = true
    if (!appt.client_id) return
    db.getClientById(appt.client_id).then(c => { if (alive) setClientRec(c) }).catch(() => {})
    return () => { alive = false }
  }, [appt.client_id])
  // Referral bonus: only while loyalty is on and a bonus is set; front desk can record who referred this client from here
  const [referral, setReferral] = useState({ bonus: 0, name: '' })
  const [referOpen, setReferOpen] = useState(false)
  useEffect(() => {
    let alive = true
    if (!appt.client_id) return
    Promise.all([db.getSettings(), db.getReferrerName(appt.client_id).catch(() => '')]).then(([s, name]) => {
      const bonus = String(s?.loyalty_enabled).toLowerCase() === 'true' ? Math.max(0, parseInt(s?.referral_bonus_credits, 10) || 0) : 0
      if (alive) setReferral({ bonus, name: name || '' })
    }).catch(() => {})
    return () => { alive = false }
  }, [appt.client_id])
  const guestOf = guestOfName(appt.customer_name, clientRec?.name)
  const noteCount = [appt.internal_notes, appt.customer_notes, clientRec?.client_notes, clientRec?.notes].filter(n => n && String(n).trim()).length
  const hide = useContactHidden()

  const style = STATUS_STYLE[appt.status] ?? STATUS_STYLE.booked
  const first = appt.items[0]
  const start = first ? utcToSalon(first.start_at) : null
  const done = appt.status === 'completed' || appt.status === 'cancelled'

  async function run(fn) {
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }

  const guests = []
  for (const it of appt.items) {
    let g = guests.find(x => x.index === it.guest_index)
    if (!g) { g = { index: it.guest_index, name: it.guest_index === 0 ? (it.guest_name || appt.customer_name) : (it.guest_name || `${t.cal_guest} ${it.guest_index + 1}`), items: [] }; guests.push(g) }
    g.items.push(it)
  }

  const statusLabel = s => t[`cal_status_${s}`] ?? s

  // Rename: only for a walk-in / "no name" visit, never a real client (the shared Walk-In record is not touched).
  const canRename = canEdit && !done && (appt.source === 'walk_in' || !appt.client_id || /^(no name|walk[- ]?in)$/i.test((appt.customer_name || '').trim()))
  async function saveName() {
    try {
      await db.renameAppointmentCustomer(appt.id, renaming)
      setRenaming(null); toast(t.cal_renameSaved); onChanged?.()
    } catch (e) { toast(e.message || String(e), 'error') }
  }

  // Visit stages (same as Checkout → In progress): Arrived / Start / Finish per tech / No-show. Today's open visits only.
  const todayStr = torontoToday()
  const showProgress = canEdit && ['booked', 'arrived', 'started'].includes(appt.status) && start?.date === todayStr
  const running = showProgress ? runningTechs(appt) : []
  const hhmmAt = iso => iso ? new Date(iso).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' }) : ''
  async function markStage(kind, hhmm) {
    try {
      let atIso = null
      if (hhmm) { const [h, m] = hhmm.split(':').map(Number); atIso = salonToUtc(todayStr, h * 60 + m).toISOString() }
      if (kind === 'arrive') await db.setServiceArrived(appt.id, atIso)
      else await db.setServiceStart(appt.id, atIso)
      setStage(null)
      toast(kind === 'arrive' ? t.wk_arrivedDone : t.wk_startedDone)
      // The calendar status follows (same as picking it in the status box); the booked time is not touched
      if (kind === 'arrive' && appt.status === 'booked') await onStatus('arrived')
      else if (kind === 'start' && appt.status !== 'started') await onStatus('started')
      else onChanged?.()
    } catch (e) { toast(e.message || String(e), 'error') }
  }
  async function finishTech(techId) {
    const name = techs.find(x => x.id === techId)?.name ?? ''
    if (!window.confirm(t.wk_finishConfirm0.replace('{name}', name))) return
    try { await db.techFinishedEarly(appt.id, techId); toast(t.wk_finishedRecorded); onChanged?.() } catch (e) { toast(e.message || String(e), 'error') }
  }
  async function noShow() {
    if (!window.confirm(t.wk_noShowConfirm.replace('{name}', appt.customer_name || t.cal_walkIn))) return
    run(() => onStatus('no_show'))
  }
  // Split Booking: front desk, group bookings, before checkout; never the person who booked.
  const canSplit = !!onSplit && guests.length > 1 && ['pending', 'booked', 'arrived', 'started'].includes(appt.status)

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-200" style={{ background: style.bg }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium" style={{ color: style.text }}>
              {start && formatDateLabel(start.date, { weekday: 'long', month: 'long', day: 'numeric' })}
              {start && ` · ${formatMinutes(start.minutes)}`}
            </p>
            {renaming !== null ? (
              <div className="flex items-center gap-2 mt-0.5">
                <input autoFocus value={renaming} onChange={e => setRenaming(nameCase(e.target.value))} onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setRenaming(null) }}
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-pink-400" />
                <button type="button" onClick={saveName} disabled={!renaming.trim()} className="rounded-lg bg-pink-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">{t.cal_save ?? 'Save'}</button>
                <button type="button" onClick={() => setRenaming(null)} className="text-sm text-gray-600 hover:underline">{t.wk_cancel}</button>
              </div>
            ) : (
            <>
            <h2 className="text-xl font-bold text-gray-900 truncate mt-0.5">{appt.customer_name}{canRename && <button type="button" onClick={() => setRenaming(/^(no name|walk[- ]?in)$/i.test((appt.customer_name || '').trim()) ? '' : appt.customer_name || '')} title={t.cal_rename} aria-label={t.cal_rename} className="ml-2 align-middle text-gray-500 hover:text-pink-700"><Pencil size={15} /></button>}{isNewClient && <span className="ml-2 align-middle text-[11px] font-bold px-1.5 py-0.5 rounded bg-pink-600 text-white">{t.cal_newClient}</span>}</h2>
            {guestOf && <p className="text-sm font-semibold text-indigo-700">{t.cal_guestOf.replace('{name}', guestOf)}</p>}
            </>
            )}
            {isNewClient && <p className="text-xs font-semibold text-pink-700 mt-0.5">{t.cal_newClientD}</p>}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-sm text-gray-700">
              {appt.customer_phone && (hide ? <span className="flex items-center gap-1"><Phone size={13} /> {maskPhone(appt.customer_phone)}</span> : <a href={`tel:${appt.customer_phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-1 hover:underline"><Phone size={13} /> {appt.customer_phone}</a>)}
              {appt.customer_email && (hide ? <span className="flex items-center gap-1 truncate"><Mail size={13} /> {maskEmailAddress(appt.customer_email)}</span> : <a href={`mailto:${appt.customer_email}`} className="flex items-center gap-1 hover:underline truncate"><Mail size={13} /> {appt.customer_email}</a>)}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {appt.client_id && (
                <button type="button" onClick={() => setProfileOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white/80 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-white">
                  <UserRound size={14} /> {t.cal_viewProfile}
                </button>
              )}
              {appt.client_id && isManager && referral.bonus > 0 && (isNewClient || referral.name) && (referral.name ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-green-50 border border-green-200 px-3 py-1.5 text-sm font-medium text-green-800"><Gift size={14} /> {t.cal_referredBy.replace('{name}', referral.name)}</span>
              ) : (
                <button type="button" onClick={() => setReferOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white/80 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-white">
                  <Gift size={14} /> {t.cal_referBtn}
                </button>
              ))}
              <button type="button" onClick={() => setNotesOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white/80 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-white">
                <FileText size={14} /> {t.cal_notes}
                {noteCount > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-pink-600 text-white text-[11px] font-bold flex items-center justify-center">{noteCount}</span>}
              </button>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 shrink-0"><X size={20} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          {canEdit && !done && appt.status !== 'pending' ? (
            <select
              value={appt.status}
              disabled={busy}
              onChange={e => run(() => onStatus(e.target.value))}
              className="text-sm font-semibold rounded-full px-3 py-1 border bg-white"
              style={{ borderColor: style.border, color: style.text }}
            >
              {MANUAL_STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
          ) : (
            <span className="text-sm font-semibold rounded-full px-3 py-1 border bg-white" style={{ borderColor: style.border, color: style.text }}>
              {statusLabel(appt.status)}
            </span>
          )}
          {appt.source === 'online' && (
            <span className="flex items-center gap-1 text-xs font-medium text-gray-700 bg-white/70 rounded-full px-2 py-1"><Globe size={12} /> {t.cal_online}</span>
          )}
          {appt.source === 'walk_in' && (
            <span className="text-xs font-medium text-gray-700 bg-white/70 rounded-full px-2 py-1">{t.cal_walkIn}</span>
          )}
          {appt.booking_code && (
            <span className="text-xs font-medium text-gray-700 bg-white/70 rounded-full px-2 py-1" title={t.cal_bookingId}>
              {t.cal_bookingId}: <span className="font-mono font-semibold tracking-wider select-all">{appt.booking_code}</span>
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
        {hasOpenChangeRequest(appt) && (
          <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm">
            <p className="font-semibold text-amber-900 flex items-center gap-1.5"><MessageSquare size={15} /> {t.cal_changeRequested}</p>
            <p className="text-amber-900 mt-1 whitespace-pre-wrap">“{appt.change_request}”</p>
            {appt.change_requested_at && (
              <p className="text-xs text-amber-700 mt-1">
                {new Date(appt.change_requested_at).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
            )}
            <p className="text-xs text-amber-800 mt-2">{t.cal_changeRequestHelp}</p>
            <div className="flex flex-wrap gap-2 mt-2">
              {appt.customer_phone && !hide && (
                <a href={`tel:${appt.customer_phone.replace(/[^\d+]/g, '')}`}
                  className="flex items-center gap-1 bg-white border border-amber-300 rounded-lg px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100">
                  <Phone size={14} /> {appt.customer_phone}
                </a>
              )}
              {onChangeRequestHandled && (
                <button disabled={busy} onClick={() => run(onChangeRequestHandled)}
                  className="flex items-center gap-1 bg-amber-600 text-white rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-amber-700 disabled:opacity-60">
                  <Check size={14} /> {t.cal_markHandled}
                </button>
              )}
            </div>
          </div>
        )}
        {appt.status === 'cancelled' && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-800">
            {appt.cancelled_by_customer ? t.cal_cancelledByClient : t.cal_status_cancelled}
            {appt.cancel_reason && !appt.cancelled_by_customer && <span className="text-red-700"> · {appt.cancel_reason}</span>}
          </div>
        )}

        {appt.status === 'pending' && isManager && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-sm text-amber-800 mb-2">{t.cal_status_pending}</p>
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => run(onApprove)}
                className="flex-1 flex items-center justify-center gap-1 bg-green-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-green-700 disabled:opacity-50">
                <Check size={15} /> {t.cal_approve}
              </button>
              <button disabled={busy} onClick={() => run(onDecline)}
                className="flex-1 flex items-center justify-center gap-1 border border-red-300 text-red-700 rounded-lg py-2 text-sm font-medium hover:bg-red-50 disabled:opacity-50">
                <Ban size={15} /> {t.cal_decline}
              </button>
            </div>
          </div>
        )}

        {showProgress && (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 flex flex-col gap-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t.cal_progress}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => setStage({ kind: 'arrive', time: '' })}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50">
                {appt.arrived_at ? t.wk_arrivedAt.replace('{time}', hhmmAt(appt.arrived_at)) : t.wk_arrived}
              </button>
              <button type="button" disabled={busy} onClick={() => setStage({ kind: 'start', time: '' })}
                className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50">
                {appt.service_start_marked && appt.service_started_at ? t.wk_startedAtBtn.replace('{time}', hhmmAt(appt.service_started_at)) : t.wk_startBtn}
              </button>
              {running.map(r => (
                <button key={r.techId} type="button" disabled={busy} onClick={() => finishTech(r.techId)}
                  className="rounded-lg border border-green-300 bg-green-50 px-3 py-1.5 text-sm font-semibold text-green-900 hover:bg-green-100 disabled:opacity-50">
                  {t.cal_progFinish.replace('{name}', techs.find(x => x.id === r.techId)?.name ?? '')}
                </button>
              ))}
              {!appt.arrived_at && !appt.service_started_at && appt.status !== 'started' && (
                <button type="button" disabled={busy} onClick={noShow}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">{t.wk_noShow}</button>
              )}
            </div>
            {stage && (
              <div className="rounded-lg border border-gray-200 bg-white p-3 flex flex-col gap-2">
                <p className="text-sm font-semibold text-gray-900">{(stage.kind === 'arrive' ? t.wk_arriveTitle : t.wk_startTitle).replace('{name}', appt.customer_name || t.cal_walkIn)}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => markStage(stage.kind, null)} className="rounded-lg bg-pink-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-pink-700">{t.wk_nowBtn}</button>
                  <input type="time" value={stage.time} onChange={e => setStage(x => ({ ...x, time: e.target.value }))} className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm" />
                  <button type="button" disabled={!stage.time} onClick={() => markStage(stage.kind, stage.time)} className="rounded-lg border border-pink-300 bg-pink-50 px-3 py-1.5 text-sm font-semibold text-pink-900 disabled:opacity-40">{t.wk_saveTime}</button>
                  <button type="button" onClick={() => setStage(null)} className="text-sm text-gray-600 hover:underline">{t.wk_cancel}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {guests.map(g => (
          <div key={g.index}>
            {(guests.length > 1 || (onSplitService && g.items.length > 1)) && (
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide truncate">{guests.length > 1 ? g.name : ''}</p>
                {onSplitService && g.items.length > 1 && ['pending', 'booked', 'arrived'].includes(appt.status) && (
                  <button type="button" onClick={() => onSplitService(g.index)} title={t.cal_spBtnT}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:border-pink-400 hover:text-pink-700">
                    <Users size={13} /> {t.cal_spBtn}
                  </button>
                )}
                {canSplit && g.index > 0 && (
                  <button type="button" onClick={() => setSplitGuest(g)} title={t.cal_splitT}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 hover:border-pink-400 hover:text-pink-700">
                    <Scissors size={13} /> {t.cal_split}
                  </button>
                )}
              </div>
            )}
            <div className="flex flex-col gap-2">
              {g.items.map(it => {
                const s = utcToSalon(it.start_at)
                const dur = Math.round((Date.parse(it.end_at) - Date.parse(it.start_at)) / 60000)
                const tech = techs.find(x => x.id === it.tech_id)
                return (
                  <div key={it.id} className="flex items-start gap-3 p-3 rounded-lg border border-gray-100" style={{ borderLeft: `4px solid ${techColor(tech)}` }}>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900">{it.service_name}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {formatMinutes(s.minutes)} – {formatMinutes(s.minutes + dur)} · {formatDuration(dur)}
                      </p>
                      <p className="text-xs text-gray-700 mt-0.5 flex items-center gap-1">
                        {tech?.name ?? '—'}
                        {it.tech_requested && <Heart size={11} className="text-pink-500 fill-pink-500" />}
                        {it.flexible && ['booked', 'pending'].includes(appt.status) && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700" title={t.cal_anyTagT}>{t.cal_anyTag}</span>}
                      </p>
                      {hoursIssues?.get(it.id) && !done && (
                        <p className="text-xs font-semibold text-red-700 mt-0.5 flex items-start gap-1">
                          <AlertTriangle size={11} className="shrink-0 mt-0.5" />
                          {t.hp_item.replace('{tech}', tech?.name ?? '').replace('{reason}', t[`hp_reason_${hoursIssues.get(it.id).kind}`] ?? '')}
                        </p>
                      )}
                      {tech && !tech.is_active && !done && (
                        <p className="text-xs text-amber-700 mt-0.5 flex items-center gap-1">
                          <AlertTriangle size={11} className="shrink-0" /> {t.cal_techInactive}
                        </p>
                      )}
                    </div>
                    {needsPrice(appt, it) && canEdit && onSetPrice
                      ? <PriceInput t={t} quick={quickPricesFor(it.service_id)} onSave={p => onSetPrice(it.id, p)} />
                      : (
                        <span className={`text-sm font-semibold flex items-center gap-1 ${needsPrice(appt, it) ? 'text-red-600' : 'text-gray-800'}`}>
                          {needsPrice(appt, it) && <AlertCircle size={14} />}
                          {priceLabel(it.price, fmt)}
                        </span>
                      )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {Number(appt.promo_discount) > 0 && (
          <p className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-800">
            Online promo: <strong>{appt.promo_name}</strong> −{fmt(appt.promo_discount)} (applied at checkout{appt.promo_loyalty_stack ? "" : "; loyalty credits can't be used with it"})
          </p>
        )}
        <div className="flex items-center justify-between border-t border-gray-100 pt-3">
          <span className="text-sm text-gray-600">{t.cal_total}</span>
          <span className="text-lg font-bold text-gray-900">{totalLabel(appt.items, fmt)}</span>
        </div>

        <p className="text-xs text-gray-400">
          {t.cal_bookedBy} {new Date(appt.created_at).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })}
        </p>

        {!canEdit && <p className="text-xs text-gray-500 italic">{t.cal_readOnly}</p>}

        {confirmCancel && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex flex-col gap-2">
            <p className="text-sm font-medium text-red-800">{t.cal_cancelAppt}?</p>
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder={t.cal_cancelReason}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-400" />
            <div className="flex gap-2">
              <button onClick={() => setConfirmCancel(false)} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm bg-white hover:bg-gray-50">{t.cal_keepAppt}</button>
              <button disabled={busy} onClick={() => run(() => onCancelAppt(reason))}
                className="flex-1 bg-red-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-red-700 disabled:opacity-50">{t.cal_confirmCancel}</button>
            </div>
          </div>
        )}
      </div>

      {notesOpen && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onClick={() => setNotesOpen(false)}>
          <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl flex flex-col gap-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-lg font-bold text-gray-900">{t.cal_notes} · {appt.customer_name}</h3>
              <button type="button" onClick={() => setNotesOpen(false)} aria-label={t.cal_close ?? 'Close'} className="text-gray-500 hover:text-gray-800"><X size={20} /></button>
            </div>
            <NoteBlock title={t.cal_staffNotes} hint={t.cal_hintAppt} text={appt.internal_notes} empty={t.cal_noNote} />
            <NoteBlock title={t.cal_clientNotes} hint={t.cal_hintClient} empty={t.cal_noNote}
              parts={[[t.cal_withBooking, appt.customer_notes], [t.cal_onProfile, clientRec?.client_notes]]} />
            <NoteBlock title={t.cal_profileStaffNotes} hint={t.cal_hintProfile} text={clientRec?.notes} empty={appt.client_id ? t.cal_noNote : t.cal_noClientRecord} />
          </div>
        </div>
      )}

      {splitGuest && (
        <SplitGuestDialog t={t} guestName={splitGuest.name}
          defaultName={splitGuest.items[0]?.guest_name ?? ''}
          onClose={() => setSplitGuest(null)}
          onSplit={async who => { await onSplit(splitGuest.index, who); setSplitGuest(null) }} />
      )}

      {referOpen && appt.client_id && (
        <div className="fixed inset-0 z-[70] bg-white p-4 overflow-y-auto">
          <ReferrerStep clientId={appt.client_id} bonus={referral.bonus} view="medium"
            onDone={name => { setReferral(r => ({ ...r, name })); setReferOpen(false); toast(t.cal_referSaved.replace('{name}', name), 'ok') }}
            onCancel={() => setReferOpen(false)} />
        </div>
      )}
      {profileOpen && appt.client_id && <ClientProfile clientId={appt.client_id} onClose={() => setProfileOpen(false)} />}

      {/* Footer */}
      <div className="border-t border-gray-200 px-5 py-3 flex flex-wrap items-center gap-2 bg-white">
        {appt.status === 'completed' && appt.slip_id && (
          <Link to={`/slips/${appt.slip_id}`} className="flex-1 flex items-center justify-center gap-1.5 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50">
            <FileText size={15} /> {t.cal_viewSlip}
          </Link>
        )}
        {canEdit && !done && (
          <>
            {!confirmCancel && (
              <button onClick={() => setConfirmCancel(true)} className="text-sm text-red-600 hover:underline px-1">{t.cal_cancelAppt}</button>
            )}
            <div className="flex-1" />
            <button onClick={onEdit} className="flex items-center gap-1.5 border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm hover:bg-gray-50">
              <Pencil size={14} /> {t.cal_edit}
            </button>
            {appt.status !== 'pending' && (
              <button onClick={onCheckout} className="flex items-center gap-1.5 bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-medium hover:bg-pink-700">
                <Receipt size={15} /> {t.cal_checkout}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Inline price entry for a TBD service — so reception can fill it in before checkout. */
function PriceInput({ t, quick = [], onSave }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const amount = parseFloat(value)
  async function commit(n) {
    if (!(n > 0)) return
    setBusy(true); setErr('')
    try { await onSave(Math.round(n * 100) / 100) } catch (ex) { setErr(ex.message); setBusy(false) }
  }
  function save(e) {
    e.preventDefault()
    commit(amount)
  }
  return (
    <form onSubmit={save} className="flex flex-col items-end gap-1 shrink-0">
      <span className="flex items-center gap-1 text-[11px] font-semibold text-red-600"><AlertCircle size={12} /> TBD</span>
      <div className="flex items-center gap-1">
        <div className="relative">
          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-sm text-gray-400">$</span>
          <input type="number" inputMode="decimal" step="0.01" min="0.01" value={value} onChange={e => setValue(e.target.value)}
            placeholder="0.00" aria-label={t.cal_setPrice}
            className="w-20 border border-red-300 rounded-lg pl-5 pr-1.5 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500" />
        </div>
        <button type="submit" disabled={busy || !(amount > 0)}
          className="bg-pink-600 text-white rounded-lg px-2.5 py-1 text-xs font-semibold hover:bg-pink-700 disabled:opacity-40">
          {t.cal_save}
        </button>
      </div>
      {quick.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1 max-w-[11rem]">
          {quick.map(p => (
            <button key={p} type="button" disabled={busy} onClick={() => commit(p)}
              className="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-gray-700 hover:border-pink-400 hover:text-pink-700 disabled:opacity-40">
              ${p % 1 ? p.toFixed(2) : p}
            </button>
          ))}
        </div>
      )}
      {err && <span className="text-[11px] text-red-600">{err}</span>}
    </form>
  )
}

// One kind of note in the Notes window: a title, who writes it, and the text (or "None").
function NoteBlock({ title, hint, text = null, parts = null, empty }) {
  const rows = parts ? parts.filter(([, v]) => v && String(v).trim()) : (text && String(text).trim() ? [[null, text]] : [])
  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{title}</p>
      <p className="text-xs text-gray-400 mb-1.5">{hint}</p>
      {rows.length === 0
        ? <p className="text-sm text-gray-400 italic">{empty}</p>
        : rows.map(([label, v], i) => (
          <div key={i} className="mb-1.5 last:mb-0">
            {label && <p className="text-[11px] font-medium text-gray-500 mb-0.5">{label}</p>}
            <p className="text-sm text-gray-800 whitespace-pre-wrap bg-gray-50 rounded-lg p-3">{v}</p>
          </div>
        ))}
    </div>
  )
}
