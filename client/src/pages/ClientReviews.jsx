import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Star, Send, Loader2, ExternalLink, AlertTriangle } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { ClientTabs } from '../components/SectionTabs.jsx'
import { toast } from '../components/Toast.jsx'
import { reviewStatus } from '../utils/reviews.mjs'
import { formatDate } from '../utils/clientFormat.js'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
const REVIEW_DEFAULT_MESSAGE = 'Hi {first name}, thank you for visiting {salon}! If you enjoyed your visit, a quick Google review helps us a lot. It only takes a minute.'

// Clients → Reviews (owner): ask recent clients for a Google review, see who was asked and who opened the link.
// Google never says who reviewed, so "Reviewed" is a tick the owner sets.
export default function ClientReviews() {
  const { t } = useLanguage()
  const [rows, setRows] = useState(null)
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState({ url: '', message: '' })
  const [busyId, setBusyId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [tick, setTick] = useState(0)
  const load = () => setTick(n => n + 1)
  useEffect(() => {
    let alive = true
    Promise.all([db.getReviewVisits(), db.getSettings()]).then(([visits, s]) => {
      if (!alive) return
      setRows(visits); setSettings(s)
      setForm({ url: String(s.review_google_url ?? ''), message: String(s.review_message ?? '') })
    }).catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [tick])

  const hasUrl = /^https:\/\/\S+$/i.test(form.url.trim()) && form.url.trim() === String(settings?.review_google_url ?? '').trim()

  async function saveSettings(e) {
    e.preventDefault()
    const url = form.url.trim()
    if (url && !/^https:\/\/\S+$/i.test(url)) { toast(t.rv_badUrl, 'error'); return }
    setSaving(true)
    try {
      await db.updateSettings({ review_google_url: url, review_message: form.message.trim() })
      toast(t.rv_saved); load()
    } catch (err) { toast(err.message, 'error') }
    setSaving(false)
  }
  async function send(row) {
    setBusyId(row.slipId)
    try { await db.clientMail('review-send', { slipId: row.slipId }); toast(fill(t.rv_sentTo, { name: row.clientName })); load() } catch (err) { toast(err.message, 'error') }
    setBusyId('')
  }
  const canAsk = row => hasUrl && !row.blocked && !row.request
  const [picked, setPicked] = useState(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const askable = (rows?.list || []).filter(canAsk)
  const chosen = askable.filter(r => picked.has(r.slipId))
  const togglePick = id => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  async function sendSelected() {
    setBulkBusy(true)
    let ok = 0, fail = 0
    for (const row of chosen) {
      try { await db.clientMail('review-send', { slipId: row.slipId }); ok++ } catch { fail++ }
    }
    setPicked(new Set()); setBulkBusy(false)
    toast(fill(t.rv_bulkDone, { ok, fail }), fail ? 'error' : 'ok'); load()
  }
  async function markReviewed(row, done) {
    try { await db.markReviewDone(row.request.id, done); load() } catch (err) { toast(err.message, 'error') }
  }

  if (error) return <p className="text-sm text-red-600 text-center py-16">{error}</p>
  if (!rows || !settings) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>

  return (
    <div className="max-w-3xl mx-auto pb-16">
      <ClientTabs />
      <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Star size={22} className="text-pink-600" /> {t.rv_title}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-5">{t.rv_intro}</p>

      {!rows.migrated && (
        <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-4 py-3 mb-5 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {t.rv_needMigration}</p>
      )}

      <form onSubmit={saveSettings} className="bg-white rounded-xl border border-gray-200 p-5 mb-5 flex flex-col gap-3">
        <h2 className="font-semibold text-gray-800">{t.rv_settings}</h2>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.rv_url}</span>
          <input value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} placeholder="https://g.page/r/…/review" className={`${INPUT} w-full`} />
          <span className="block text-xs text-gray-500 mt-1">{t.rv_urlHint}</span>
        </label>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.rv_message}</span>
          <textarea rows={4} value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} placeholder={REVIEW_DEFAULT_MESSAGE} className={`${INPUT} w-full`} />
          <span className="block text-xs text-gray-500 mt-1">{t.rv_messageHint}</span>
        </label>
        <button type="submit" disabled={saving} className="self-start bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">{saving ? '…' : t.rv_save}</button>
      </form>

      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        <div className="p-4"><h2 className="font-semibold text-gray-800">{t.rv_recent}</h2><p className="text-xs text-gray-500 mt-0.5">{t.rv_recentHint}</p></div>
        {rows.list.length === 0 && <p className="p-5 text-sm text-gray-400 text-center">{t.rv_none}</p>}
        {askable.length > 0 && (
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-gray-50">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={chosen.length === askable.length} onChange={e => setPicked(e.target.checked ? new Set(askable.map(r => r.slipId)) : new Set())} className="w-4 h-4 accent-pink-600" /> {t.rv_selectAll}
            </label>
            <button type="button" disabled={!chosen.length || bulkBusy} onClick={sendSelected}
              className="inline-flex items-center gap-1.5 bg-pink-600 text-white px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
              {bulkBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {fill(t.rv_sendSelected, { n: chosen.length })}
            </button>
          </div>
        )}
        {rows.list.map(row => {
          const st = reviewStatus(row)
          return (
            <div key={row.slipId} className="p-4 flex flex-wrap items-center gap-3 justify-between">
              {canAsk(row) && <input type="checkbox" checked={picked.has(row.slipId)} onChange={() => togglePick(row.slipId)} className="w-4 h-4 accent-pink-600 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900 truncate">{row.clientName}</p>
                <p className="text-xs text-gray-500">{formatDate(row.date)} · {row.services || '—'}</p>
                <p className={`text-xs mt-0.5 font-medium ${st === 'reviewed' ? 'text-green-700' : st === 'opened' ? 'text-sky-700' : st === 'sent' ? 'text-gray-600' : 'text-gray-400'}`}>
                  {st === 'reviewed' ? t.rv_stReviewed : st === 'opened' ? t.rv_stOpened : st === 'sent' ? fill(t.rv_stSent, { date: formatDate(row.request.sent_at.slice(0, 10)) }) : row.blocked === 'unsubscribed' ? t.rv_stUnsub : row.blocked === 'no_email' ? t.rv_stNoEmail : t.rv_stNone}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {row.request && (
                  <label className="flex items-center gap-1.5 text-sm text-gray-700">
                    <input type="checkbox" checked={!!row.request.reviewed_at} onChange={e => markReviewed(row, e.target.checked)} className="w-4 h-4 accent-pink-600" /> {t.rv_reviewed}
                  </label>
                )}
                {!row.request && (
                  <button type="button" disabled={!hasUrl || !!row.blocked || busyId === row.slipId} onClick={() => send(row)} title={!hasUrl ? t.rv_needUrl : ''}
                    className="inline-flex items-center gap-1.5 bg-pink-600 text-white px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
                    {busyId === row.slipId ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {t.rv_send}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-xs text-gray-400 mt-3 flex items-center gap-1"><ExternalLink size={12} /> {t.rv_googleNote} <Link to="/admin/emails" className="underline">{t.nav_setEmails}</Link></p>
    </div>
  )
}
