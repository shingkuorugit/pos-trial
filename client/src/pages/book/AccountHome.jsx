import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Gift, Plus, Loader2 } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { lastRebookable, visitToItems, visitTech, rebookLink, sinceText, firstOpenings } from '../../utils/rebook.mjs'
import { bookingApi, getSession } from './bookingApi.js'
import TechAvatar from './TechAvatar.jsx'

// Cards for the signed-in client's home (My Appointments). `salon` = booking API config
// (online menu + techs), `data` = account-me.

const CARD = 'bg-white rounded-2xl border border-gray-200'
const EYEBROW = 'text-xs font-semibold uppercase tracking-[0.12em]'
export const MAX_FAVOURITES = 3

const lineFor = (items, techId) => items.flatMap(it => [
  { serviceId: it.mainId, techId, asAddon: false },
  ...it.addonIds.map(id => ({ serviceId: id, techId, asAddon: true })),
])

/** "Time for a refresh?" — the last visit, the tech's next openings, one tap to book it again. */
export function RefreshCard({ data, salon }) {
  const pick = salon?.enabled ? lastRebookable(data.history, salon.services, salon.techs) : null
  const [openings, setOpenings] = useState(null)
  const key = pick ? JSON.stringify([pick.items, pick.techId]) : ''

  useEffect(() => {
    if (!pick) return
    let alive = true
    bookingApi('availability', { guests: [{ name: '', lines: lineFor(pick.items, pick.techId) }], from: salon.today, days: 14, maxStay: 0 })
      .then(res => { if (alive) setOpenings(firstOpenings(res.slots, 3)) })
      .catch(() => { if (alive) setOpenings([]) })
    return () => { alive = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!pick) return null
  const tech = salon.techs.find(t => t.id === pick.techId)
  const serviceName = salon.services.find(s => s.id === pick.items[0].mainId)?.name ?? 'last visit'
  return (
    <div className={`${CARD} border-pink-700! border-2 p-5`}>
      <p className={`${EYEBROW} text-pink-700`}>Time for a refresh?</p>
      <h2 className="book-heading text-2xl font-semibold text-gray-900 mt-2 leading-snug">
        It's been {sinceText(pick.visit.date, salon.today)} since your {serviceName.toLowerCase()}{tech ? ` with ${tech.name}` : ''}.
      </h2>
      <p className="text-sm text-gray-500 mt-3 mb-2">{tech ? `${tech.name}'s next openings` : 'Next openings'}</p>
      {openings === null ? (
        <p className="flex items-center gap-2 text-sm text-gray-400 py-2"><Loader2 size={14} className="animate-spin" /> Finding times…</p>
      ) : openings.length === 0 ? (
        <p className="text-sm text-gray-500 py-1">No openings in the next two weeks. Try another day or professional.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {openings.map(o => (
            <Link key={`${o.date}-${o.start}`} to={rebookLink({ items: pick.items, techId: pick.techId, date: o.date, start: o.start })}
              className="rounded-full border border-pink-200 bg-pink-50/60 px-4 py-2 text-sm text-gray-900 hover:border-pink-400">
              {formatDateLabel(o.date, { weekday: 'short' })} {formatMinutes(o.start)}
            </Link>
          ))}
        </div>
      )}
      <Link to={rebookLink({ items: pick.items, techId: pick.techId })}
        className="mt-4 w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 flex items-center justify-center">
        Book again{tech ? ` with ${tech.name}` : ''}
      </Link>
      <Link to="/book" className="mt-3 block text-center text-sm font-medium text-pink-700 underline">Book something else</Link>
    </div>
  )
}

/** First visit: big call to action instead of the refresh card. */
export function WelcomeCard({ loyalty }) {
  const earn = loyalty && loyalty.spend > 0
  return (
    <div className="rounded-2xl bg-pink-700 text-white p-5">
      <p className={`${EYEBROW} text-pink-100`}>Welcome</p>
      <h2 className="book-heading text-2xl font-semibold mt-2 leading-snug">Book your first visit.</h2>
      <p className="text-sm text-pink-100 mt-2">
        {earn ? `Every $${loyalty.spend.toFixed(0)} you spend earns a rewards credit, so this is where your rewards start.` : 'Pick a service and a time that suits you. It only takes a minute.'}
      </p>
      <Link to="/book" className="mt-4 w-full bg-white text-pink-700 rounded-xl py-3 font-semibold hover:bg-pink-50 flex items-center justify-center">
        Book your first visit
      </Link>
    </div>
  )
}

/** Loyalty credits (only while the salon's loyalty program is on — account-me sends null otherwise). */
export function RewardsCard({ loyalty, salonName }) {
  const [how, setHow] = useState(false)
  if (!loyalty) return null
  const { credits, value, spend } = loyalty
  return (
    <div className={`${CARD} p-5`}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold text-gray-900"><Gift size={18} className="text-pink-700" /> {salonName ? `${salonName} Rewards` : 'Rewards'}</p>
        <button type="button" onClick={() => setHow(h => !h)} className="text-sm text-pink-700 underline">{how ? 'Close' : 'How it works'}</button>
      </div>
      <p className="mt-3"><span className="text-4xl font-bold text-gray-900">{credits}</span> <span className="text-gray-500">credit{credits === 1 ? '' : 's'}</span></p>
      {value > 0 && (
        <p className="text-sm text-gray-700 mt-1">
          {credits > 0 ? <>Worth <strong>{fmt(credits * value)} off</strong> — just ask at checkout.</> : `Each credit is worth ${fmt(value)} off a visit.`}
        </p>
      )}
      {how && (
        <p className="text-sm text-gray-600 bg-gray-50 rounded-xl px-3 py-2.5 mt-3">
          {spend > 0 ? `You earn 1 credit for every $${spend.toFixed(0)} you spend on services. ` : 'The salon adds credits to your account. '}
          {value > 0 ? `Each credit takes ${fmt(value)} off a visit; tell us at checkout when you'd like to use them.` : 'Ask at checkout to use them.'}
        </p>
      )}
    </div>
  )
}

/**
 * Favourite professionals (max 3, shown first when booking) with a Book button each.
 * Edits save immediately. `welcome` = new account: open the picker straight away, with Skip.
 */
export function TechsCard({ data, onProfile, welcome }) {
  const techs = data.techs ?? []
  const favIds = (data.profile.preferredTechIds ?? []).filter(id => techs.some(t => t.id === id))
  const [skipped, setSkipped] = useState(() => { try { return localStorage.getItem('fav_skip') === '1' } catch { return false } })
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!techs.length) return null
  if (welcome && skipped && !favIds.length) return null
  const picking = editing || (welcome && !favIds.length)

  async function toggle(id) {
    setError('')
    const next = favIds.includes(id) ? favIds.filter(x => x !== id) : [...favIds, id]
    if (next.length > MAX_FAVOURITES) { setError(`You can pick up to ${MAX_FAVOURITES}.`); return }
    setBusy(true)
    try {
      const res = await bookingApi('account-update', { session: getSession(), preferredTechIds: next })
      onProfile(res.profile)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  function skip() {
    try { localStorage.setItem('fav_skip', '1') } catch { /* ignore */ }
    setSkipped(true)
  }

  return (
    <div className={`${CARD} p-5`}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-gray-900">Your professionals</p>
        {picking
          ? (welcome && !favIds.length ? <button type="button" onClick={skip} className="text-sm text-pink-700 underline">Skip</button>
            : <button type="button" onClick={() => setEditing(false)} className="text-sm text-pink-700 underline">Done</button>)
          : <button type="button" onClick={() => setEditing(true)} className="text-sm text-pink-700 underline">Edit</button>}
      </div>
      {picking ? (
        <>
          <p className="text-sm text-gray-500 mt-1 mb-3">Pick up to {MAX_FAVOURITES}. They'll show first when you book.</p>
          <div className="flex flex-wrap gap-2">
            {techs.map(t => {
              const on = favIds.includes(t.id)
              return (
                <button key={t.id} type="button" disabled={busy} onClick={() => toggle(t.id)} aria-pressed={on}
                  className={`flex items-center gap-2 rounded-full border pl-1 pr-4 py-1 text-sm disabled:opacity-60 ${on ? 'border-pink-600 bg-pink-50 text-pink-800 font-semibold' : 'border-gray-200 text-gray-800 hover:border-gray-300'}`}>
                  <TechAvatar name={t.name} photoUrl={t.photoUrl} color={t.color} size="w-8 h-8 text-xs" />
                  {t.name}
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-3 gap-3 mt-4">
          {favIds.map(id => {
            const t = techs.find(x => x.id === id)
            return (
              <div key={id} className="flex flex-col items-center gap-2 min-w-0">
                <TechAvatar name={t.name} photoUrl={t.photoUrl} color={t.color} size="w-16 h-16 text-xl" />
                <p className="text-sm font-medium text-gray-900 truncate max-w-full">{t.name}</p>
                <Link to={rebookLink({ techId: id })} className="w-full text-center rounded-xl border border-pink-200 bg-pink-50/60 py-2 text-sm font-semibold text-pink-700 hover:border-pink-400">Book</Link>
              </div>
            )
          })}
          {favIds.length < MAX_FAVOURITES && (
            <button type="button" onClick={() => setEditing(true)} className="flex flex-col items-center gap-2 text-gray-500 hover:text-pink-700">
              <span className="w-16 h-16 rounded-full border-2 border-dashed border-pink-200 flex items-center justify-center text-pink-700"><Plus size={20} /></span>
              <span className="text-sm">Add</span>
            </button>
          )}
        </div>
      )}
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </div>
  )
}

/** Last few visits with a Rebook button each; "See all" shows the full history. */
export function RecentVisits({ data, salon }) {
  const [all, setAll] = useState(false)
  if (data.historyLocked) {
    return <div className={`${CARD} p-5 text-center text-sm text-gray-500`}>Verify your email above to see your past visits.</div>
  }
  if (!data.history.length) return null
  const list = all ? data.history : data.history.slice(0, 3)
  return (
    <div className={`${CARD} px-5 pt-4 pb-1`}>
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-100">
        <p className="font-semibold text-gray-900">Recent visits</p>
        {data.history.length > 3 && (
          <button type="button" onClick={() => setAll(a => !a)} className="text-sm text-pink-700 underline">{all ? 'Show less' : 'See all'}</button>
        )}
      </div>
      <div className="divide-y divide-gray-100">
        {list.map((v, i) => {
          const items = salon?.enabled ? visitToItems(v.services, salon.services) : []
          const techId = items.length ? visitTech(v.services, items, salon.techs) : null
          const techs = [...new Set(v.services.map(s => s.tech).filter(Boolean))].join(', ')
          return (
            <div key={i} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900 truncate">{v.services.map(s => s.name).join(', ')}</p>
                <p className="text-sm text-gray-500">{[techs, formatDateLabel(v.date, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ')}</p>
              </div>
              {items.length > 0 && (
                <Link to={rebookLink({ items, techId })} className="shrink-0 rounded-xl border border-pink-200 bg-pink-50/60 px-4 py-2.5 text-sm font-semibold text-pink-700 hover:border-pink-400">Rebook</Link>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
