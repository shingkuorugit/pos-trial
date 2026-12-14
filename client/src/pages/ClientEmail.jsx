import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Megaphone, Users, Send, Loader2, Search, AlertTriangle, History, UserPlus, ChevronDown, CheckCircle2, FlaskConical } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { ClientTabs } from '../components/SectionTabs.jsx'
import RichTextEditor from '../components/RichTextEditor.jsx'
import { ConfirmDialog } from '../components/calendar/Dialogs.jsx'
import { toast } from '../components/Toast.jsx'
import { sanitizeRich, richIsEmpty, RICH_SIZES } from '../utils/richText.mjs'
import SendPasswordModal from '../components/SendPasswordModal.jsx'
import PromoBuilder from '../components/PromoBuilder.jsx'
import { EMPTY_PROMO, promoProblem, promoPayload } from '../utils/promoBuilder.mjs'
import { promoAudience, inviteAudience, INVITE_DEFAULTS, MAIL_BATCH, SUBJECT_MAX, BUTTON_LABEL_MAX } from '../utils/clientMail.mjs'

// Clients → Email clients (owner only).
//  Main: promotions / news to clients who opted in to marketing email (CASL).
//  Secondary (collapsed): invite clients imported from a CRM to create an
//  online account — usually used once, right after importing.
// The server (api/_lib/clientMail.mjs) re-checks every recipient before sending.

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const DAY = 86400000

function daysSince(date) {
  if (!date) return Infinity
  const t = Date.parse(`${String(date).slice(0, 10)}T12:00:00`)
  return Number.isFinite(t) ? (Date.now() - t) / DAY : Infinity
}

function Card({ icon: Icon, title, desc, children, right }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Icon size={16} /> {title}</h2>
          {desc && <p className="text-xs text-gray-500 mt-1">{desc}</p>}
        </div>
        {right}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  )
}

/** Recipient picker: filters are applied by the parent; this lists + ticks. */
function RecipientList({ clients, selected, setSelected, withAccounts, extraBadge }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const all = clients.length > 0 && clients.every(c => selected.has(c.id))
  const count = clients.filter(c => selected.has(c.id)).length
  return (
    <div>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm text-gray-700">{fill(t.ce_selected, { n: count, total: clients.length })}</p>
        <div className="flex items-center gap-3 text-sm">
          <button type="button" className="text-pink-600 hover:underline" onClick={() => setSelected(new Set(all ? [] : clients.map(c => c.id)))}>
            {all ? t.ce_selectNone : t.ce_selectAll}
          </button>
          <button type="button" className="text-gray-600 hover:underline inline-flex items-center gap-1" onClick={() => setOpen(o => !o)}>
            {open ? t.ce_hideList : t.ce_showList} <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-2 max-h-72 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
          {clients.length === 0 && <p className="text-sm text-gray-500 p-3">{t.ce_noneMatch}</p>}
          {clients.map(c => (
            <label key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" className="w-4 h-4 accent-pink-600" checked={selected.has(c.id)}
                onChange={e => setSelected(s => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n })} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-gray-800 truncate">{c.name}</span>
                <span className="block text-xs text-gray-500 truncate">{c.email}</span>
              </span>
              {withAccounts?.has(c.id) && <span className="text-[11px] bg-green-50 text-green-700 rounded-full px-2 py-0.5 shrink-0">{t.ce_hasAccount}</span>}
              {extraBadge?.(c)}
              <span className="text-xs text-gray-400 shrink-0 w-20 text-right">{c.last_visit_date ? String(c.last_visit_date).slice(0, 10) : '—'}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

/** Rough in-page look of the email (the real one: "Send me a test"). */
function Preview({ salonName, subject, body, buttonLabel, buttonUrl }) {
  const { t } = useLanguage()
  const html = sanitizeRich(body)
    .replace(/\{\s*first[ _]?name\s*\}/gi, 'Anna')
    .replace(/\{\s*salon\s*\}/gi, salonName)
    .replace(/<span data-size="(sm|lg|xl)">/g, (_, s) => `<span style="font-size:${RICH_SIZES[s]}px">`)
    .replace(/<p>/g, '<p style="margin:0 0 10px">')
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
      <p className="text-xs text-gray-500 mb-2">{t.ce_subjectLabel}: <span className="font-medium text-gray-800">{(subject || '—').replace(/\{\s*first[ _]?name\s*\}/gi, 'Anna').replace(/\{\s*salon\s*\}/gi, salonName)}</span></p>
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-pink-600 mb-3">{salonName}</p>
        <div className="text-[15px] text-gray-700 leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
        {buttonLabel && buttonUrl && (
          <div className="text-center mt-4"><span className="inline-block bg-pink-600 text-white rounded-lg px-5 py-2.5 text-sm font-semibold">{buttonLabel}</span></div>
        )}
        <p className="text-[11px] text-gray-400 text-center mt-5 border-t border-gray-100 pt-3">{t.ce_previewFooter}</p>
      </div>
    </div>
  )
}

/**
 * Everyone matching the filters is ticked unless the owner unticked them, so
 * changing a filter needs no extra state syncing.
 */
function useSelection(filtered) {
  const [excluded, setExcluded] = useState(() => new Set())
  const selected = useMemo(() => new Set(filtered.filter(c => !excluded.has(c.id)).map(c => c.id)), [filtered, excluded])
  const setSelected = next => {
    const value = typeof next === 'function' ? next(selected) : next
    setExcluded(ex => {
      const n = new Set(ex)
      for (const c of filtered) { if (value.has(c.id)) n.delete(c.id); else n.add(c.id) }
      return n
    })
  }
  return [selected, setSelected]
}

/** Sends `ids` in batches; resumable after an error. */
function useSender() {
  const [job, setJob] = useState(null) // { kind, campaignId, ids, done, sent, skipped, error, running }
  async function run(next) {
    let j = { ...next, running: true, error: '' }
    setJob(j)
    try {
      if (!j.campaignId) {
        const { campaignId } = await db.clientMail('start', { kind: j.kind, ...j.msg, promo: j.promo, password: j.password, plannedCount: j.ids.length })
        j = { ...j, campaignId, password: undefined } // never kept after the send is started
      }
      while (j.done < j.ids.length) {
        const chunk = j.ids.slice(j.done, j.done + MAIL_BATCH)
        const r = await db.clientMail('send', { campaignId: j.campaignId, clientIds: chunk })
        j = { ...j, done: j.done + chunk.length, sent: j.sent + r.sent, skipped: j.skipped + r.skipped }
        setJob(j)
      }
      j = { ...j, running: false }
    } catch (err) {
      j = { ...j, running: false, error: err.message }
    }
    setJob(j)
    return j
  }
  return { job, setJob, start: (kind, msg, ids, promo = null, password = '') => run({ kind, msg, ids, promo, password, done: 0, sent: 0, skipped: 0 }), resume: () => run(job) }
}

function Progress({ job, onResume, onClose }) {
  const { t } = useLanguage()
  if (!job) return null
  const pct = job.ids.length ? Math.round((job.done / job.ids.length) * 100) : 0
  return (
    <div className={`rounded-lg px-4 py-3 text-sm ${job.error ? 'bg-red-50 text-red-800' : job.running ? 'bg-pink-50 text-pink-900' : 'bg-green-50 text-green-800'}`}>
      {job.running && <p className="flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> {fill(t.ce_sending, { done: job.done, total: job.ids.length })}</p>}
      {job.running && <div className="h-1.5 bg-white rounded-full mt-2 overflow-hidden"><div className="h-full bg-pink-600 transition-all" style={{ width: `${pct}%` }} /></div>}
      {!job.running && !job.error && (
        <p className="flex items-center gap-2"><CheckCircle2 size={15} /> {fill(t.ce_doneMsg, { n: job.sent })}{job.skipped ? ` ${fill(t.ce_skippedMsg, { n: job.skipped })}` : ''}</p>
      )}
      {job.error && (
        <>
          <p>{job.error}</p>
          <p className="mt-1">{fill(t.ce_partial, { sent: job.sent, left: job.ids.length - job.done })}</p>
          <button type="button" onClick={onResume} className="mt-2 text-sm font-semibold underline">{t.ce_resume}</button>
        </>
      )}
      {!job.running && <button type="button" onClick={onClose} className="mt-2 ml-3 text-sm underline opacity-70">{t.ce_dismiss}</button>}
    </div>
  )
}

export default function ClientEmail() {
  const { t } = useLanguage()
  const [clients, setClients] = useState(null)
  const [withAccounts, setWithAccounts] = useState(null)
  const [status, setStatus] = useState(null)
  const [history, setHistory] = useState(null)
  const [loadError, setLoadError] = useState('')

  const reloadHistory = () => db.getEmailCampaigns().then(setHistory)
  useEffect(() => {
    Promise.all([db.getClients(), db.getClientIdsWithAccounts(), db.clientMail('status').catch(err => ({ error: err.message })), db.getEmailCampaigns()])
      .then(([cl, acc, st, hist]) => { setClients(cl); setWithAccounts(acc); setStatus(st); setHistory(hist) })
      .catch(err => setLoadError(err.message))
  }, [])

  if (loadError) return <p className="text-sm text-red-600 text-center py-16">{loadError}</p>
  if (!clients) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>

  // Both come back null until migration 041 has been run
  const migrated = withAccounts !== null && history !== null
  const blocked = status?.error || (status && (!status.configured || !status.hasAddress))

  return (
    <div className="max-w-3xl mx-auto pb-16">
      <ClientTabs />
      <h1 className="text-2xl font-bold text-gray-900">{t.ce_title}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-5">{t.ce_intro}</p>

      {!migrated && (
        <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-4 py-3 mb-5 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {t.ce_needMigration}</p>
      )}
      {migrated && blocked && (
        <div className="text-sm text-amber-800 bg-amber-50 rounded-lg px-4 py-3 mb-5 flex gap-2">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            {status?.error && <p>{status.error}</p>}
            {status && !status.error && !status.configured && <p>{t.ce_notConfigured}</p>}
            {status && !status.error && !status.hasAddress && <p>{t.ce_noAddress} <Link to="/admin/emails" className="underline font-medium">{t.nav_setEmails}</Link></p>}
          </div>
        </div>
      )}

      {migrated && (
        <div className="flex flex-col gap-5">
          <PromoSection clients={clients} withAccounts={withAccounts} salonName={status?.salonName || ''} disabled={!!blocked} onSent={reloadHistory} />
          <HistorySection history={history} />
          <InviteSection clients={clients} withAccounts={withAccounts} salonName={status?.salonName || ''} days={status?.inviteDays ?? 30}
            disabled={!!blocked} onSent={() => { reloadHistory(); db.getClients().then(setClients) }} />
        </div>
      )}
    </div>
  )
}

function PromoSection({ clients, withAccounts, salonName, disabled, onSent }) {
  const { t } = useLanguage()
  const audience = useMemo(() => promoAudience(clients), [clients])
  const [q, setQ] = useState('')
  const [account, setAccount] = useState('any') // any | yes | no
  const [visit, setVisit] = useState('any')     // any | 30 | 90 | 180 | 365 | over180
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return audience.filter(c => {
      if (s && !`${c.name} ${c.email} ${c.phone ?? ''}`.toLowerCase().includes(s)) return false
      if (account === 'yes' && !withAccounts?.has(c.id)) return false
      if (account === 'no' && withAccounts?.has(c.id)) return false
      const d = daysSince(c.last_visit_date)
      if (visit === 'over180') return d > 180
      if (visit !== 'any' && d > Number(visit)) return false
      return true
    })
  }, [audience, q, account, visit, withAccounts])
  const [selected, setSelected] = useSelection(filtered)

  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [withButton, setWithButton] = useState(true)
  const [buttonLabel, setButtonLabel] = useState('Book now')
  const [buttonUrl, setButtonUrl] = useState(() => `${window.location.origin}/book`)
  const [preview, setPreview] = useState(false)
  const [testing, setTesting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [promoOn, setPromoOn] = useState(false)
  const [promo, setPromo] = useState(EMPTY_PROMO)
  const sender = useSender()

  const ids = filtered.filter(c => selected.has(c.id)).map(c => c.id)
  const ownButton = withButton && !promoOn // with a promo the button is the personal link, made for each client
  const msg = { subject: subject.trim(), body, buttonLabel: ownButton ? buttonLabel.trim() : '', buttonUrl: ownButton ? buttonUrl.trim() : '' }
  const problem = !msg.subject ? t.ce_needSubject : richIsEmpty(sanitizeRich(body)) ? t.ce_needBody
    : promoOn && promoProblem(promo, t) ? promoProblem(promo, t)
    : ownButton && (!msg.buttonLabel || !/^https?:\/\/\S+$/i.test(msg.buttonUrl)) ? t.ce_needButton : ''

  async function test() {
    setTesting(true)
    try { const r = await db.clientMail('test', { kind: 'promo', ...msg }); toast(fill(t.ce_testSent, { email: r.sentTo })) } catch (err) { toast(err.message, 'error') }
    setTesting(false)
  }
  const [askPw, setAskPw] = useState(false)
  async function send(password) {
    setAskPw(false)
    const j = await sender.start('promo', msg, ids, promoOn ? promoPayload(promo) : null, password)
    if (!j.error) { setSubject(''); setBody(''); setPromoOn(false); setPromo(EMPTY_PROMO) }
    onSent()
  }

  return (
    <Card icon={Megaphone} title={t.ce_promoTitle} desc={t.ce_promoDesc}>
      {/* Audience */}
      <p className="text-sm font-semibold text-gray-800 flex items-center gap-1.5"><Users size={14} /> {fill(t.ce_subscribed, { n: audience.length })}</p>
      <p className="text-xs text-gray-500 mt-0.5">{t.ce_subscribedHint}</p>
      <div className="flex flex-wrap gap-2 mt-3">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t.ce_search} className={`${INPUT} w-full pl-8`} />
        </div>
        <select value={account} onChange={e => setAccount(e.target.value)} className={INPUT} aria-label={t.ce_fAccount}>
          <option value="any">{t.ce_fAccountAny}</option>
          <option value="yes">{t.ce_fAccountYes}</option>
          <option value="no">{t.ce_fAccountNo}</option>
        </select>
        <select value={visit} onChange={e => setVisit(e.target.value)} className={INPUT} aria-label={t.ce_fVisit}>
          <option value="any">{t.ce_fVisitAny}</option>
          {[30, 90, 180, 365].map(d => <option key={d} value={d}>{fill(t.ce_fVisitWithin, { n: d })}</option>)}
          <option value="over180">{t.ce_fVisitOver}</option>
        </select>
      </div>
      <div className="mt-3">
        <RecipientList clients={filtered} selected={selected} setSelected={setSelected} withAccounts={withAccounts} />
      </div>

      {/* Message */}
      <div className="mt-6 flex flex-col gap-3">
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.ce_subjectLabel}</span>
          <input value={subject} maxLength={SUBJECT_MAX} onChange={e => setSubject(e.target.value)} placeholder={t.ce_subjectPh} className={`${INPUT} w-full`} />
        </label>
        <div>
          <p className="text-sm font-medium text-gray-700 mb-1">{t.ce_bodyLabel}</p>
          <RichTextEditor value={body} onChange={setBody} placeholder={t.ce_bodyPh} />
          <p className="text-xs text-gray-500 mt-1">{t.ce_firstNameTip}</p>
        </div>
        <PromoBuilder on={promoOn} setOn={setPromoOn} promo={promo} setPromo={setPromo} />
        {!promoOn && <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={withButton} onChange={e => setWithButton(e.target.checked)} className="w-4 h-4 accent-pink-600" /> {t.ce_addButton}
        </label>}
        {ownButton && (
          <div className="grid sm:grid-cols-[180px_1fr] gap-2">
            <input value={buttonLabel} maxLength={BUTTON_LABEL_MAX} onChange={e => setButtonLabel(e.target.value)} placeholder={t.ce_buttonLabel} className={INPUT} />
            <input value={buttonUrl} onChange={e => setButtonUrl(e.target.value)} placeholder="https://" className={INPUT} />
          </div>
        )}
        <button type="button" onClick={() => setPreview(p => !p)} className="self-start text-sm font-medium text-pink-600 hover:underline">
          {preview ? t.lg_hidePreview : t.lg_showPreview}
        </button>
        {preview && <Preview salonName={salonName} subject={subject} body={body} buttonLabel={msg.buttonLabel} buttonUrl={msg.buttonUrl} />}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={disabled || !!problem || testing || sender.job?.running} onClick={test}
          className="inline-flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
          {testing ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />} {t.ce_test}
        </button>
        <button type="button" disabled={disabled || !!problem || !ids.length || sender.job?.running} onClick={() => setConfirm(true)}
          className="inline-flex items-center gap-1.5 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
          <Send size={14} /> {fill(t.ce_sendTo, { n: ids.length })}
        </button>
        {problem && <span className="text-xs text-gray-500">{problem}</span>}
      </div>
      <div className="mt-3"><Progress job={sender.job} onResume={sender.resume} onClose={() => sender.setJob(null)} /></div>

      {confirm && (
        <ConfirmDialog title={fill(t.ce_confirmTitle, { n: ids.length })} message={t.ce_confirmMsg}
          confirmLabel={t.ce_confirmYes} cancelLabel={t.cancel} onConfirm={() => { setConfirm(false); setAskPw(true) }} onCancel={() => setConfirm(false)} />
      )}
      {askPw && <SendPasswordModal onCancel={() => setAskPw(false)} onVerified={send} />}
    </Card>
  )
}

function HistorySection({ history }) {
  const { t } = useLanguage()
  if (!history?.length) return null
  return (
    <Card icon={History} title={t.ce_historyTitle}>
      <div className="divide-y divide-gray-100">
        {history.map(h => (
          <div key={h.id} className="py-2.5 flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-gray-800 truncate">{h.kind === 'invite' ? t.ce_historyInvite : h.subject}</p>
              <p className="text-xs text-gray-500">{new Date(h.created_at).toLocaleString()} · {h.created_by_name}</p>
            </div>
            <p className="text-xs text-gray-600 shrink-0 text-right">
              {fill(t.ce_historySent, { n: h.sent_count })}
              {h.sent_count + h.skipped_count < h.planned_count && <span className="block text-amber-700">{fill(t.ce_historyUnfinished, { n: h.planned_count - h.sent_count - h.skipped_count })}</span>}
            </p>
          </div>
        ))}
      </div>
    </Card>
  )
}

function InviteSection({ clients, withAccounts, salonName, days, disabled, onSent }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [notInvited, setNotInvited] = useState(true)
  const audience = useMemo(() => inviteAudience(clients, withAccounts), [clients, withAccounts])
  const filtered = useMemo(() => audience.filter(c => !notInvited || !c.account_invited_at), [audience, notInvited])
  const [selected, setSelected] = useSelection(filtered)
  const [subject, setSubject] = useState(INVITE_DEFAULTS.subject)
  const [body, setBody] = useState(INVITE_DEFAULTS.body)
  const [testing, setTesting] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const sender = useSender()
  const ids = filtered.filter(c => selected.has(c.id)).map(c => c.id)
  const msg = { subject: subject.trim(), body, buttonLabel: INVITE_DEFAULTS.buttonLabel, buttonUrl: '' }

  async function test() {
    setTesting(true)
    try { const r = await db.clientMail('test', { kind: 'invite', ...msg }); toast(fill(t.ce_testSent, { email: r.sentTo })) } catch (err) { toast(err.message, 'error') }
    setTesting(false)
  }
  const [askPw, setAskPw] = useState(false)
  async function send(password) {
    setAskPw(false)
    await sender.start('invite', msg, ids, null, password)
    onSent()
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-3 p-5 text-left">
        <span>
          <span className="font-semibold text-gray-800 flex items-center gap-2"><UserPlus size={16} /> {t.ce_inviteTitle}</span>
          <span className="block text-xs text-gray-500 mt-1">{t.ce_inviteDesc}</span>
        </span>
        <ChevronDown size={18} className={`text-gray-400 shrink-0 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-5 pb-5">
          <p className="text-sm text-gray-700">{fill(t.ce_inviteWho, { n: audience.length })}</p>
          <label className="flex items-center gap-2 text-sm text-gray-700 mt-2">
            <input type="checkbox" checked={notInvited} onChange={e => setNotInvited(e.target.checked)} className="w-4 h-4 accent-pink-600" /> {t.ce_inviteOnlyNew}
          </label>
          <div className="mt-3">
            <RecipientList clients={filtered} selected={selected} setSelected={setSelected} withAccounts={null}
              extraBadge={c => c.account_invited_at ? <span className="text-[11px] bg-gray-100 text-gray-600 rounded-full px-2 py-0.5 shrink-0">{t.ce_invited}</span> : null} />
          </div>
          <div className="mt-5 flex flex-col gap-3">
            <label className="text-sm">
              <span className="block font-medium text-gray-700 mb-1">{t.ce_subjectLabel}</span>
              <input value={subject} maxLength={SUBJECT_MAX} onChange={e => setSubject(e.target.value)} className={`${INPUT} w-full`} />
            </label>
            <div>
              <p className="text-sm font-medium text-gray-700 mb-1">{t.ce_bodyLabel}</p>
              <RichTextEditor value={body} onChange={setBody} />
              <p className="text-xs text-gray-500 mt-1">{fill(t.ce_inviteTip, { days })}</p>
            </div>
            <Preview salonName={salonName} subject={subject} body={body} buttonLabel={INVITE_DEFAULTS.buttonLabel} buttonUrl="#" />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled || testing || sender.job?.running} onClick={test}
              className="inline-flex items-center gap-1.5 border border-gray-300 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
              {testing ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />} {t.ce_test}
            </button>
            <button type="button" disabled={disabled || !ids.length || sender.job?.running} onClick={() => setConfirm(true)}
              className="inline-flex items-center gap-1.5 bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
              <Send size={14} /> {fill(t.ce_inviteSend, { n: ids.length })}
            </button>
          </div>
          <div className="mt-3"><Progress job={sender.job} onResume={sender.resume} onClose={() => sender.setJob(null)} /></div>
          {confirm && (
            <ConfirmDialog title={fill(t.ce_inviteConfirm, { n: ids.length })} message={t.ce_inviteConfirmMsg}
              confirmLabel={t.ce_confirmYes} cancelLabel={t.cancel} onConfirm={() => { setConfirm(false); setAskPw(true) }} onCancel={() => setConfirm(false)} />
          )}
          {askPw && <SendPasswordModal onCancel={() => setAskPw(false)} onVerified={send} />}
        </div>
      )}
    </div>
  )
}
