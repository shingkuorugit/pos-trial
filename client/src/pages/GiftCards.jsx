import { Fragment, useEffect, useMemo, useState } from 'react'
import { Gift, Search } from 'lucide-react'
import { db } from '../lib/db.js'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useGiftCardsOn } from '../hooks/useGiftCards.js'
import { toast } from '../components/Toast.jsx'
import { fmt } from '../utils/calculations.js'
import { fill } from '../utils/adminTranslations.js'
import { GIFT_STATUSES, filterGiftCards, giftTotals, isLegacyCard } from '../utils/giftCard.mjs'

const BADGE = {
  sold: 'bg-sky-100 text-sky-800',
  partial: 'bg-amber-100 text-amber-800',
  redeemed: 'bg-green-100 text-green-800',
  refunded: 'bg-purple-100 text-purple-800',
  void: 'bg-gray-200 text-gray-600',
}
const when = iso => (iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }) : '')

/** Gift cards tab (owner + manager): every card sold, its status and balance, and its history. Numbers are never typed or edited here. */
export default function GiftCards() {
  const { t } = useLanguage()
  const { role } = useAuth()
  const on = useGiftCardsOn()
  const isOwner = role === 'owner'
  const [cards, setCards] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)   // card id whose history is showing
  const [events, setEvents] = useState({ id: null, list: [] })   // history of the open card
  const [busy, setBusy] = useState(false)

  const load = () => db.getGiftCards().then(c => { setCards(c); setError('') }).catch(e => setError(e.message || t.gc_loadFail))
  useEffect(() => { if (on) load() }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return undefined
    let alive = true
    db.getGiftCardEvents(open).then(list => { if (alive) setEvents({ id: open, list }) }).catch(() => {})
    return () => { alive = false }
  }, [open, cards])

  const shown = useMemo(() => filterGiftCards(cards, { status, q }), [cards, status, q])
  const totals = useMemo(() => giftTotals(cards), [cards])

  async function refund(c) {
    if (!window.confirm(fill(t.gc_refundConfirm, { amount: fmt(c.remaining_balance), code: c.code }))) return
    setBusy(true)
    try { const amt = await db.refundGiftCard(c.id); toast(fill(t.gc_refundDone, { amount: fmt(amt) })); await load() } catch (e) { toast(e.message || String(e), 'error') }
    setBusy(false)
  }

  if (on === false) return <div className="max-w-2xl mx-auto p-6 text-gray-600">{t.gc_off}</div>

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-6">
      <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2 mb-4"><Gift size={22} className="text-pink-600" /> {t.gc_title}</h1>

      <div className="grid grid-cols-3 gap-3 mb-4">
        {[[t.gc_count, totals.count], [t.gc_soldTotal, fmt(totals.sold)], [t.gc_owed, fmt(totals.owed)]].map(([label, v]) => (
          <div key={label} className="bg-white rounded-xl border border-gray-200 p-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className="text-lg font-bold text-gray-900">{v}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[12rem]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t.gc_search} autoComplete="off"
            className="w-full border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500" />
        </div>
        {['', ...GIFT_STATUSES].map(s => (
          <button key={s || 'all'} type="button" onClick={() => setStatus(s)}
            className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${status === s ? 'border-pink-600 bg-pink-50 text-pink-700' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
            {s ? t['gc_st_' + s] : t.gc_all}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500 text-left">
            <tr><th className="px-3 py-2">{t.gc_number}</th><th className="px-3 py-2">{t.gc_buyerCol}</th><th className="px-3 py-2 text-right">{t.gc_amountCol}</th><th className="px-3 py-2 text-right">{t.gc_balanceCol}</th><th className="px-3 py-2">{t.gc_dateCol}</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody>
            {(cards ?? []).length === 0 || shown.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-gray-400">{t.gc_none}</td></tr>
            ) : shown.map(c => (
              <Fragment key={c.id}>
                <tr className="border-t border-gray-100 hover:bg-gray-50 cursor-pointer" onClick={() => setOpen(open === c.id ? null : c.id)}>
                  <td className="px-3 py-2 font-mono font-bold text-gray-900 whitespace-nowrap">
                    {c.code} {isLegacyCard(c.code) && <span className="ml-1 text-[11px] font-sans font-medium text-gray-500">{t.gc_legacy}</span>}
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-xs font-semibold font-sans ${BADGE[c.status] ?? BADGE.void}`}>{t['gc_st_' + c.status] ?? c.status}</span>
                  </td>
                  <td className="px-3 py-2 text-gray-700">{c.buyer_name || '—'}{c.buyer_phone ? <span className="block text-xs text-gray-400">{c.buyer_phone}</span> : null}</td>
                  <td className="px-3 py-2 text-right">{fmt(c.original_amount)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(c.remaining_balance)}</td>
                  <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{when(c.created_at)}{c.sold_by_name ? <span className="block text-xs text-gray-400">{c.sold_by_name}</span> : null}</td>
                  <td className="px-3 py-2 text-gray-400 text-xs">{t.gc_history}</td>
                </tr>
                {open === c.id && (
                  <tr className="bg-gray-50">
                    <td colSpan={6} className="px-4 py-3">
                      <ul className="text-sm text-gray-700 flex flex-col gap-1">
                        {(events.id === c.id ? events.list : []).map(e => (
                          <li key={e.id} className="flex flex-wrap gap-x-3">
                            <span className="text-gray-500 w-40">{when(e.created_at)}</span>
                            <span className="font-medium">{t['gc_ev_' + e.kind] ?? e.kind}</span>
                            <span>{fmt(e.amount)}</span>
                            {e.by_name && <span className="text-gray-400">{e.by_name}</span>}
                            {e.note && <span className="text-gray-400">· {e.note}</span>}
                          </li>
                        ))}
                      </ul>
                      {isOwner && (c.status === 'sold' || c.status === 'partial') && (
                        <button type="button" disabled={busy} onClick={() => refund(c)}
                          className="mt-3 border border-red-300 text-red-700 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-red-50 disabled:opacity-50">{t.gc_refund}</button>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
