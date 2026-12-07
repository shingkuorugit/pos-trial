import { useEffect, useMemo, useState } from 'react'
import { Gift, Search } from 'lucide-react'
import { db } from '../lib/db.js'
import { useLanguage } from '../context/LanguageContext'
import { toast } from './Toast.jsx'

/** Owner only (Loyalty page): give any client loyalty credits. The database enforces owner-only and logs it. */
export default function AddCredits({ onAdded }) {
  const { t } = useLanguage()
  const [clients, setClients] = useState(null)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)
  const [count, setCount] = useState('1')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { db.getClients().then(setClients).catch(() => setClients([])) }, [])

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 2 || !clients) return []
    const digits = s.replace(/\D/g, '')
    return clients.filter(c => c.name?.toLowerCase().includes(s) || (digits.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(digits))).slice(0, 6)
  }, [q, clients])

  async function add(e) {
    e.preventDefault()
    const n = parseInt(count, 10)
    if (!picked || !Number.isInteger(n) || n < 1) return
    setBusy(true)
    try {
      const total = await db.addClientCredits(picked.id, n, note.trim())
      toast(t.loyalty_addDone.replace('{n}', n).replace('{name}', picked.name).replace('{total}', total), 'ok')
      setClients(cs => cs?.map(c => (c.id === picked.id ? { ...c, referral_credits: total } : c)))
      setPicked(null); setQ(''); setCount('1'); setNote('')
      onAdded?.()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
      <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Gift size={16} /> {t.loyalty_addTitle}</h2>
      <p className="text-xs text-gray-500 mt-0.5 mb-3">{t.loyalty_addHint}</p>
      <form onSubmit={add} className="flex flex-col gap-3">
        {picked ? (
          <div className="flex items-center justify-between rounded-lg bg-pink-50 px-3 py-2 text-sm">
            <span className="font-medium text-gray-900">{picked.name} <span className="text-xs text-gray-500">· {t.loyalty_addHas.replace('{n}', picked.referral_credits || 0)}</span></span>
            <button type="button" onClick={() => setPicked(null)} className="text-xs text-pink-700 hover:underline">×</button>
          </div>
        ) : (
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t.loyalty_addSearch}
              className="w-full border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
            {q.trim().length >= 2 && (
              <div className="mt-1 border border-gray-200 rounded-lg divide-y divide-gray-100">
                {matches.length === 0
                  ? <p className="px-3 py-2 text-sm text-gray-400">{clients ? t.loyalty_addNone : t.loading}</p>
                  : matches.map(c => (
                    <button key={c.id} type="button" onClick={() => setPicked(c)} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
                      {c.name} <span className="text-xs text-gray-400">{c.phone}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <label className="text-xs font-medium text-gray-600">{t.loyalty_addAmount}
            <input type="number" min="1" max="1000" step="1" value={count} onChange={e => setCount(e.target.value)}
              className="mt-1 block w-28 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </label>
          <label className="text-xs font-medium text-gray-600 flex-1 min-w-[10rem]">{t.loyalty_addNote}
            <input value={note} maxLength={200} onChange={e => setNote(e.target.value)}
              className="mt-1 block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
          </label>
        </div>
        <button type="submit" disabled={!picked || busy} className="self-start bg-pink-600 text-white rounded-lg px-4 py-2 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50">
          {t.loyalty_addBtn}
        </button>
      </form>
    </div>
  )
}
