import { useEffect, useState } from 'react'
import { RefreshCw, Send, Loader2, AlertTriangle } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { fill } from '../utils/adminTranslations.js'
import { ClientTabs } from '../components/SectionTabs.jsx'
import { toast } from '../components/Toast.jsx'
import Switch from '../components/Switch.jsx'
import { formatDate } from '../utils/clientFormat.js'
import { REBOOK_DEFAULT_SUBJECT, REBOOK_DEFAULT_MESSAGE, REBOOK_DEFAULT_DAYS, cleanAfterDays } from '../utils/rebookAuto.mjs'

const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

// Clients → Rebook (owner): automatic "ready for your next visit?" emails. Marketing under CASL, so see the two switches.
export default function ClientRebook() {
  const { t } = useLanguage()
  const [settings, setSettings] = useState(null)
  const [info, setInfo] = useState(null)
  const [form, setForm] = useState({ days: String(REBOOK_DEFAULT_DAYS), subject: '', message: '' })
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  const load = () => setTick(n => n + 1)

  useEffect(() => {
    let alive = true
    Promise.all([db.getSettings(), db.clientMail('rebook-preview')]).then(([s, i]) => {
      if (!alive) return
      setSettings(s); setInfo(i)
      setForm({ days: String(s.rebook_after_days ?? REBOOK_DEFAULT_DAYS), subject: String(s.rebook_subject ?? ''), message: String(s.rebook_message ?? '') })
    }).catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [tick])

  async function flip(key, on) {
    try { await db.updateSettings({ [key]: on ? 'true' : 'false' }); setSettings(s => ({ ...s, [key]: on ? 'true' : 'false' })); toast(t.rb_saved); load() } catch (err) { toast(err.message, 'error') }
  }
  async function save(e) {
    e.preventDefault()
    setSaving(true)
    try {
      await db.updateSettings({ rebook_after_days: cleanAfterDays(form.days), rebook_subject: form.subject.trim(), rebook_message: form.message.trim() })
      toast(t.rb_saved); load()
    } catch (err) { toast(err.message, 'error') }
    setSaving(false)
  }
  async function sendTest() {
    setTesting(true)
    try { const r = await db.clientMail('rebook-test', { subject: form.subject, message: form.message }); toast(fill(t.rb_testSent, { email: r.sentTo })) } catch (err) { toast(err.message, 'error') }
    setTesting(false)
  }

  if (error) return <p className="text-sm text-red-600 text-center py-16">{error}</p>
  if (!settings || !info) return <div className="text-center py-16 text-sm text-gray-400">{t.ad_loading}</div>
  const on = String(settings.rebook_enabled) === 'true'
  const includeAll = String(settings.rebook_include_all) === 'true'
  const bookingOn = String(settings.booking_enabled) === 'true'

  return (
    <div className="max-w-3xl mx-auto pb-16">
      <ClientTabs />
      <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><RefreshCw size={22} className="text-pink-600" /> {t.rb_title}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-5">{t.rb_intro}</p>

      {!info.migrated && <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-4 py-3 mb-5 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {t.rb_needMigration}</p>}
      {on && (!info.ready.email || !info.ready.address || !bookingOn) && (
        <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-4 py-3 mb-5 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /> {!bookingOn ? t.rb_needBooking : !info.ready.email ? t.rb_needEmail : t.rb_needAddress}</p>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div><p className="font-semibold text-gray-900">{t.rb_on}</p><p className="text-xs text-gray-500 mt-0.5">{t.rb_onHint}</p></div>
          <Switch on={on} onChange={v => flip('rebook_enabled', v)} />
        </div>
        <div className="flex items-start justify-between gap-4 border-t border-gray-100 pt-4">
          <div><p className="font-semibold text-gray-900">{t.rb_all}</p><p className="text-xs text-gray-500 mt-0.5">{includeAll ? t.rb_allOnHint : t.rb_allOffHint}</p></div>
          <Switch on={includeAll} onChange={v => flip('rebook_include_all', v)} />
        </div>
      </div>

      <form onSubmit={save} className="bg-white rounded-xl border border-gray-200 p-5 mb-5 flex flex-col gap-3">
        <h2 className="font-semibold text-gray-800">{t.rb_wording}</h2>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.rb_days}</span>
          <input type="number" min="7" max="365" value={form.days} onChange={e => setForm(f => ({ ...f, days: e.target.value }))} className={`${INPUT} w-28`} />
          <span className="block text-xs text-gray-500 mt-1">{t.rb_daysHint}</span>
        </label>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.rb_subject}</span>
          <input value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} placeholder={REBOOK_DEFAULT_SUBJECT} className={`${INPUT} w-full`} />
        </label>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">{t.rb_message}</span>
          <textarea rows={4} value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} placeholder={REBOOK_DEFAULT_MESSAGE} className={`${INPUT} w-full`} />
          <span className="block text-xs text-gray-500 mt-1">{t.rb_messageHint}</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className="bg-pink-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">{saving ? '…' : t.rb_save}</button>
          <button type="button" onClick={sendTest} disabled={testing || !info.ready.email} className="inline-flex items-center gap-1.5 border border-gray-300 rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">
            {testing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {t.rb_test}
          </button>
        </div>
        <p className="text-xs text-gray-400">{t.rb_buttonNote}</p>
      </form>

      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100 mb-5">
        <div className="p-4"><h2 className="font-semibold text-gray-800">{fill(t.rb_today, { n: info.total })}</h2><p className="text-xs text-gray-500 mt-0.5">{t.rb_todayHint}{info.implied > 0 ? ` ${fill(t.rb_impliedNote, { n: info.implied })}` : ''}</p></div>
        {info.list.length === 0 && <p className="p-5 text-sm text-gray-400 text-center">{t.rb_none}</p>}
        {info.list.map((p, i) => (
          <div key={i} className="px-4 py-2.5 flex justify-between gap-3 text-sm">
            <span className="text-gray-900">{p.name}{p.implied && <span className="ml-2 text-xs text-gray-400">{t.rb_implied}</span>}</span>
            <span className="text-gray-500">{fill(t.rb_lastVisit, { date: formatDate(p.visitDate) })}</span>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        <div className="p-4"><h2 className="font-semibold text-gray-800">{t.rb_history}</h2></div>
        {info.history.length === 0 && <p className="p-5 text-sm text-gray-400 text-center">{t.rb_noHistory}</p>}
        {info.history.map((h, i) => (
          <div key={i} className="px-4 py-2.5 flex justify-between gap-3 text-sm">
            <span className="text-gray-900">{h.name}{h.implied && <span className="ml-2 text-xs text-gray-400">{t.rb_implied}</span>}</span>
            <span className="text-gray-500">{fill(t.rb_sentOn, { date: formatDate(String(h.sentAt).slice(0, 10)) })}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
