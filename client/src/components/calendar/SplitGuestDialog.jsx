import { useEffect, useMemo, useState } from 'react'
import { X, UserPlus, Scissors } from 'lucide-react'
import PhoneField from '../PhoneField.jsx'
import { db } from '../../lib/db.js'
import { displayPhone } from '../../utils/phone.mjs'
import { emailCase, nameCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

/**
 * Split Booking: pick who the guest is (existing client, new client, or walk-in),
 * then onSplit({ clientId, name, phone, email }) moves them to their own booking.
 */
export default function SplitGuestDialog({ t, guestName, defaultName = '', onSplit, onClose }) {
  const [all, setAll] = useState([])
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)              // existing client
  const [fresh, setFresh] = useState(null)                // { name, phone, email } for a new client
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { db.getClients().then(setAll).catch(() => {}) }, [])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    const digits = s.replace(/\D/g, '')
    return all.filter(c => c.name.toLowerCase().includes(s) || (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits))).slice(0, 6)
  }, [q, all])

  async function go(who) {
    setBusy(true); setErr('')
    try { await onSplit(who) } catch (ex) { setErr(ex.message); setBusy(false) }
  }

  async function confirm() {
    if (picked) return go({ clientId: picked.id, name: picked.name, phone: picked.phone ?? '', email: picked.email ?? '' })
    if (fresh) {
      const name = fresh.name.trim()
      if (!name) { setErr(t.cal_errClientName); return }
      setBusy(true); setErr('')
      try {
        const phone = fresh.phone.trim(), email = fresh.email.trim()
        const match = phone ? await db.findClientByPhone(phone) : null
        const client = match ?? await db.addClient({ name, phone, email, notes: '' })
        await onSplit({ clientId: client?.id ?? null, name, phone, email })
      } catch (ex) { setErr(ex.message); setBusy(false) }
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl flex flex-col gap-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <h3 className="text-lg font-bold text-gray-900">{t.cal_splitTitle.replace('{name}', guestName)}</h3>
            <p className="text-sm text-gray-600 mt-1">{t.cal_splitHelp}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t.cal_close} className="text-gray-500 hover:text-gray-800"><X size={20} /></button>
        </div>

        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t.cal_splitWho}</p>
          {picked ? (
            <div className="flex items-center justify-between p-3 bg-pink-50 rounded-lg">
              <div>
                <p className="font-medium text-gray-900">{picked.name}</p>
                {picked.phone && <p className="text-xs text-gray-500">{picked.phone}</p>}
              </div>
              <button type="button" onClick={() => setPicked(null)} className="text-xs text-pink-600 hover:underline">{t.cal_change}</button>
            </div>
          ) : fresh ? (
            <div className="flex flex-col gap-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
              <div className="flex justify-between items-center">
                <span className="text-xs font-medium text-gray-600 flex items-center gap-1"><UserPlus size={13} /> {t.cal_newClient.replace('+ ', '')}</span>
                <button type="button" onClick={() => setFresh(null)} className="text-xs text-gray-500 hover:underline">{t.cal_cancel}</button>
              </div>
              <input placeholder={t.cal_name} value={fresh.name} onChange={e => setFresh(f => ({ ...f, name: nameCase(e.target.value) }))} className={INPUT} autoFocus />
              <PhoneField placeholder={t.cal_phone} value={fresh.phone} onChange={v => setFresh(f => ({ ...f, phone: v }))} className={INPUT} />
              <input type="email" placeholder={t.cal_email} value={fresh.email} onChange={e => setFresh(f => ({ ...f, email: emailCase(e.target.value) }))} className={INPUT} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <input placeholder={t.cal_searchClient} value={q} onChange={e => setQ(e.target.value)} className={INPUT} autoFocus />
              {results.length > 0 && (
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  {results.map(c => (
                    <button key={c.id} type="button" onClick={() => { setPicked(c); setQ('') }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between gap-2 border-b border-gray-100 last:border-0">
                      <span className="font-medium truncate">{c.name}</span>
                      {c.phone && <span className="text-gray-400 shrink-0">{c.phone}</span>}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-3 text-sm">
                <button type="button" className="text-pink-600 hover:underline"
                  onClick={() => {
                    const s = q.trim()
                    const isPhone = /^[\d\s()+-]+$/.test(s) && s.replace(/\D/g, '').length >= 3
                    setFresh({ name: isPhone ? defaultName : (s || defaultName), phone: isPhone ? displayPhone(s) : '', email: '' })
                    setQ('')
                  }}>
                  {t.cal_newClient}
                </button>
                <span className="text-gray-300">|</span>
                <button type="button" disabled={busy} className="text-gray-600 hover:underline disabled:opacity-50"
                  onClick={() => go({ name: defaultName })}>
                  {t.cal_splitSkip}
                </button>
              </div>
            </div>
          )}
        </div>

        {err && <p className="text-sm text-red-600">{err}</p>}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 border border-gray-300 text-gray-700 rounded-lg py-2 text-sm hover:bg-gray-50 disabled:opacity-50">{t.cal_cancel}</button>
          <button type="button" onClick={confirm} disabled={busy || (!picked && !fresh)}
            className="flex-1 flex items-center justify-center gap-1.5 bg-pink-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-40">
            <Scissors size={15} /> {t.cal_splitConfirm}
          </button>
        </div>
      </div>
    </div>
  )
}
