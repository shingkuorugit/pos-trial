import { Sparkles } from 'lucide-react'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { visitRows } from './visitParts.js'
import TechAvatar from './TechAvatar.jsx'

// The brand-colour visit card shared by My Appointments ("Your next visit") and the
// booking page's confirmation ("You're booked"). `booking` = a booking summary from
// the booking API (date, start, end, code, guests[].services[{ name, tech }]).

/**
 * The card itself: eyebrow, date, time · length, one row per guest with the tech's
 * avatar, then `children` (the white buttons). With `onToggle`, the top half is one
 * button (e.g. open the full details); `corner` sits top-right.
 */
export function VisitHero({ eyebrow, booking, salon, corner = null, onToggle, expanded, children }) {
  const techByName = new Map((salon?.techs ?? []).map(t => [t.name, t]))
  const minutes = (booking.end ?? booking.start) - booking.start
  const top = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-pink-100">{eyebrow}</p>
        {corner}
      </div>
      <h2 className="book-heading text-3xl font-semibold mt-3">{formatDateLabel(booking.date, { weekday: 'short', month: 'short', day: 'numeric' })}</h2>
      <p className="text-lg font-semibold mt-1">{formatMinutes(booking.start)}{minutes > 0 ? ` · ${minutes} min` : ''}</p>
      <div className="mt-4 flex flex-col gap-2">
        {visitRows(booking).map(r => {
          const tech = r.techs.length === 1 ? techByName.get(r.techs[0]) : null
          return (
            <div key={r.key} className="flex items-center gap-3 rounded-2xl bg-white/15 px-3 py-3">
              {tech
                ? <TechAvatar name={tech.name} photoUrl={tech.photoUrl} color={tech.color} size="w-11 h-11 text-base" />
                : <span className="w-11 h-11 rounded-full bg-white/25 flex items-center justify-center text-base font-semibold shrink-0">
                  {r.techs.length === 1 && r.techs[0] !== 'Any professional' ? r.techs[0].slice(0, 1) : <Sparkles size={18} />}
                </span>}
              <div className="min-w-0">
                <p className="font-semibold leading-snug">{r.guest ? `${r.guest}: ` : ''}{r.title}</p>
                {r.techs.length > 0 && <p className="text-sm text-pink-100">{r.techs.every(x => x === 'Any professional') ? 'Any available professional' : `with ${r.techs.join(', ')}`}</p>}
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
  return (
    <div className="rounded-2xl bg-pink-800 text-white p-5">
      {onToggle
        ? <button type="button" onClick={onToggle} aria-expanded={expanded} className="block w-full text-left">{top}</button>
        : top}
      {children}
    </div>
  )
}
