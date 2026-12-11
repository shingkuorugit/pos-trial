import { useState } from 'react'
import { fmt } from '../../utils/calculations.js'
import { pointsBar, pointsMessage, rewardText } from '../../utils/pointsBar.mjs'

// Striped = credits still to come (added when the booking is paid). White stripes on the brand card.
const STRIPES = { backgroundImage: 'repeating-linear-gradient(-45deg, rgba(255,255,255,.95) 0 3px, rgba(255,255,255,.4) 3px 6px)' }

/** The bar on its own: solid = earned, striped = pending, full width = goal. */
export function PointsBar({ earned, pending, goal, value }) {
  const b = pointsBar({ earned, pending, goal })
  if (!b.goal) return null
  const reward = rewardText(b.goal, value)
  return (
    <div>
      <div className="relative h-3 rounded-full bg-white/20 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={b.goal} aria-valuenow={Math.min(b.after, b.goal)}
        aria-label={`${b.earned} credits earned, ${b.pending} pending, goal ${b.goal}`}>
        <div className="absolute inset-y-0 left-0 bg-white" style={{ width: `${b.earnedPct}%` }} />
        <div className="absolute inset-y-0" style={{ left: `${b.earnedPct}%`, width: `${b.pendingPct}%`, ...STRIPES }} />
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-pink-100">
        <span>0</span>
        <span>{b.goal}{reward ? ` · ${reward}` : ''}</span>
      </div>
    </div>
  )
}

/**
 * "Your credits" card (brand colour), used everywhere a client sees what a booking earns:
 * My Appointments, Review & confirm, the confirmation screens and the claim page.
 * Only render while the salon's loyalty program is on.
 */
export default function PointsCard({ earned = 0, pending = 0, goal = 0, value = 0, spend = 0, when = 'this visit', title = 'Your credits', how = true }) {
  const [open, setOpen] = useState(false)
  const b = pointsBar({ earned, pending, goal })
  const message = pointsMessage({ earned, pending, goal, value, when })
  return (
    <div className="rounded-3xl bg-pink-800 text-white p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pink-100">{title}</p>
        {how && (
          <button type="button" onClick={() => setOpen(o => !o)} className="min-h-8 text-sm font-semibold text-white hover:underline">
            {open ? 'Close' : 'Rewards'}
          </button>
        )}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p><span className="book-heading text-5xl font-semibold leading-none">{b.earned}</span> <span className="text-pink-100">credit{b.earned === 1 ? '' : 's'}</span></p>
        {b.pending > 0 && <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">+{b.pending} pending</span>}
      </div>
      {b.goal > 0 && <div className="mt-4"><PointsBar earned={earned} pending={pending} goal={goal} value={value} /></div>}
      {(b.goal > 0 || b.pending > 0) && (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-white" /> Earned {b.earned}</span>
          {b.pending > 0 && <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={STRIPES} /> Pending {b.pending}</span>}
        </div>
      )}
      {message && <p className="mt-4 rounded-2xl bg-white/10 px-4 py-3 text-sm">{message}</p>}
      {open && (
        <p className="mt-3 rounded-2xl bg-white/10 px-4 py-3 text-sm text-pink-50">
          {spend > 0 ? `You earn 1 credit for every $${Number(spend).toFixed(0)} you spend on services. ` : 'The salon adds credits to your account. '}
          {b.pending > 0 ? 'Pending credits are added when you pay, based on your final bill. ' : ''}
          {value > 0 ? `Each credit takes ${fmt(value)} off a visit; tell us at checkout when you'd like to use them` : 'Ask at checkout to use them'}
          {b.goal > 0 ? ", any time. You don't have to wait for the goal." : '.'}
        </p>
      )}
    </div>
  )
}
