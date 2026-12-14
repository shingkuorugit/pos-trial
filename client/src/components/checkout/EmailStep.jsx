import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { db } from '../../lib/db.js'
import { toast } from '../Toast.jsx'
import { useLanguage } from '../../context/LanguageContext'
import { emailCase } from '../../utils/textCase.mjs'
import { resetZoom } from '../../utils/resetZoom.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * "Add email" at checkout: a card pinned to the TOP (like Add name) so the iPad keyboard never covers it. Saves the email on the
 * client, then offers to email them a sign-up link: creating the online account from that link is what VERIFIES the email
 * (needed for referral credits, and for their online account). onClose() when done.
 */
export default function EmailStep({ clientId, name, onSaved, onClose }) {
  const { t } = useLanguage()
  const [loaded, setLoaded] = useState(false)
  const [oldEmail, setOldEmail] = useState('')
  const [email, setEmail] = useState('')
  const [verified, setVerified] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => resetZoom, [])
  useEffect(() => {
    let alive = true
    Promise.all([db.getClientById(clientId), db.getVerifiedClientIds().catch(() => new Set())]).then(([c, v]) => {
      if (!alive) return
      setOldEmail(c?.email ?? ''); setEmail(c?.email ?? ''); setVerified(v.has?.(clientId) ?? false); setLoaded(true)
    }).catch(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [clientId])

  async function save() {
    if (busy) return
    const clean = emailCase(email).trim()
    if (!EMAIL_RE.test(clean)) { setErr(t.wk_emailBad); return }
    setBusy(true); setErr('')
    try {
      if (clean !== oldEmail) await db.updateClient(clientId, { email: clean }, oldEmail || null)
      setOldEmail(clean)
      toast(t.wk_emailQueued.replace('{email}', clean))
      resetZoom(); onSaved(clean); onClose(); return
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const done = () => { resetZoom(); onClose() }

  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center bg-black/30 h-screen p-3">
      <div className="h-fit w-full max-w-2xl rounded-3xl bg-white p-4 shadow-2xl flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-xl font-bold text-gray-900">{t.wk_emailTitle.replace('{name}', name || '')}</h2>
          <button type="button" onClick={done} aria-label={t.wk_back}
            className="w-12 h-12 rounded-xl text-gray-600 flex items-center justify-center hover:bg-gray-100 active:bg-gray-100"><X size={26} /></button>
        </div>
        {!loaded ? <p className="text-lg text-gray-500">{t.wk_searching}</p> : verified ? (
          <p className="text-xl font-semibold text-green-700">{t.wk_emailVerified.replace('{email}', oldEmail)}</p>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); save() }}>
            <p className="text-lg text-gray-600">{t.wk_emailHint}</p>
            <div className="flex gap-3">
              <input type="email" value={email} onChange={e => setEmail(emailCase(e.target.value))} placeholder={t.wk_emailPlaceholder} autoFocus
                autoComplete="off" autoCapitalize="none" enterKeyHint="done" maxLength={120}
                className="flex-1 min-w-0 min-h-14 rounded-2xl border-2 border-gray-300 px-4 focus:outline-none focus:border-pink-500" style={{ fontSize: 'max(16px, 1.5rem)' }} />
              <button type="submit" disabled={busy} className="min-h-14 px-6 rounded-2xl bg-green-600 text-white text-xl font-bold hover:bg-green-700 active:bg-green-700 disabled:opacity-50">{t.wk_ok}</button>
            </div>
          </form>
        )}
        {err && <p className="text-lg font-semibold text-red-600">{err}</p>}
      </div>
    </div>
  )
}
