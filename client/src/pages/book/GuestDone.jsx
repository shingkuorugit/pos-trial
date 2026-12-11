import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, MapPin, UserCheck } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel, formatMinutes } from '../../utils/schedule.mjs'
import { GoogleButton, QuickAccountForm } from './AccountForms.jsx'
import { downloadIcs, withText } from './visitParts.js'
import { PointsBar } from './PointsCard.jsx'
import { creditsFor, pointsMessage } from '../../utils/pointsBar.mjs'

const priceText = p => (p > 0 ? fmt(p) : 'TBD')
const totalText = (total, varies) => (!varies ? fmt(total) : total > 0 ? `${fmt(total)} + TBD` : 'TBD')

/**
 * Confirmation for someone who booked without being signed in: the visit, the booking ID,
 * and a "save it to a free account" card (Google or a password), pushed with the loyalty
 * credits this visit earns while the salon's program is on.
 */
export default function GuestDone({ result, config, offer, emailed, onAnother, optedIn = false, hasAccount = false, mismatch = false }) {
  const [copied, setCopied] = useState(false)
  const [offerOpen, setOfferOpen] = useState(true)
  const [saved, setSaved] = useState(null) // account-create result once saved
  const pending = result.status === 'pending'
  const group = result.guests.length > 1
  const varies = result.guests.some(g => g.services.some(x => !(x.price > 0)))
  const taxRate = result.taxRate ?? 0
  const pct = (taxRate * 100).toFixed(2).replace(/\.?0+$/, '')
  const earn = config.loyalty ? creditsFor(result.subtotal, config.loyalty.spend) : 0

  function copy() {
    navigator.clipboard?.writeText(result.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => {})
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-center px-2">
        <span className="mx-auto w-16 h-16 rounded-full bg-green-100 text-green-700 flex items-center justify-center"><Check size={30} strokeWidth={3} /></span>
        <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900 mt-4">{pending ? 'Request received' : "You're booked!"}</h1>
        <p className="text-gray-600 mt-2">
          {pending
            ? 'The salon will review your booking and confirm it shortly.'
            : emailed && offer?.email
              ? `We've emailed your confirmation and booking ID to ${offer.email}.`
              : 'Keep your booking ID: you need it to change or cancel online.'}
        </p>
      </div>

      {/* The visit */}
      <div className="bg-white rounded-3xl border border-gray-200 p-5 flex flex-col gap-4">
        <div>
          <p className="text-xl font-bold text-gray-900">{formatDateLabel(result.date, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
          <p className="text-gray-700">{formatMinutes(result.start)} – {formatMinutes(result.end)}{group ? '' : ` · ${withText(result.guests)}`}</p>
        </div>
        <div className="flex items-start gap-3">
          <MapPin size={20} className="text-pink-700 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-gray-900">{config.salonName}</p>
            {config.address && <p className="text-sm text-gray-600">{config.address}</p>}
          </div>
          {config.directionsUrl && (
            <a href={config.directionsUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 min-h-10 flex items-center text-sm font-semibold text-pink-700 hover:underline">Directions</a>
          )}
        </div>
        {result.code && (
          <div className="flex items-center gap-3 rounded-2xl bg-gray-100 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-gray-500">Booking ID</p>
              <p className="font-mono text-lg font-bold tracking-[0.15em] text-gray-900 select-all">{result.code}</p>
            </div>
            <button type="button" onClick={copy} className="shrink-0 min-h-10 px-2 flex items-center gap-1 text-sm font-semibold text-pink-700 hover:underline">
              {copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}
            </button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => downloadIcs(result, config)}
            className="min-h-12 rounded-full bg-gray-900 text-white text-sm font-semibold hover:bg-black px-3">Add to calendar</button>
          <Link to={result.code ? `/book/manage?code=${encodeURIComponent(result.code)}` : '/book/manage'}
            className="min-h-12 rounded-full border border-gray-300 bg-white text-gray-900 text-sm font-semibold hover:bg-gray-50 px-3 flex items-center justify-center">Manage booking</Link>
        </div>
      </div>

      {/* Save to a free account */}
      {offer && offerOpen && (saved ? (
        <div className="bg-green-50 border border-green-200 rounded-3xl p-5 text-green-900 flex items-start gap-3">
          <UserCheck size={20} className="mt-0.5 shrink-0" />
          <p>Your account is ready. See your visits{config.loyalty ? ', credits' : ''} and change bookings under <Link to="/book/account" className="font-semibold underline">My Appointments</Link>.{saved.verifyEmailSent && <> We emailed you a 6-digit code: enter it there to confirm your email.</>}</p>
        </div>
      ) : (
        <div className="rounded-3xl border-2 border-pink-800 overflow-hidden bg-white">
          <div className="bg-pink-800 text-white px-5 py-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pink-100">{earn > 0 ? "Don't leave credits behind" : 'Save your booking'}</p>
            <p className="book-heading text-2xl sm:text-3xl font-semibold leading-tight mt-1">
              {earn > 0 ? `Earn +${earn} credit${earn === 1 ? '' : 's'} with this visit` : 'Manage your visits in a tap'}
            </p>
            <p className="text-sm text-pink-50 mt-2">
              {earn > 0
                ? 'Credits are added when you pay, based on your final bill. Save your booking to a free account to keep track of them, and manage visits in a tap.'
                : 'Save your booking to a free account to change or cancel easily, see past visits and book faster next time.'}
            </p>
            {earn > 0 && config.loyalty?.goal > 0 && (
              <div className="mt-4">
                <PointsBar earned={0} pending={earn} goal={config.loyalty.goal} value={config.loyalty.value} />
                <p className="mt-2 text-sm text-pink-50">{pointsMessage({ pending: earn, goal: config.loyalty.goal, value: config.loyalty.value, when: 'this visit' })}</p>
              </div>
            )}
          </div>
          <div className="px-5 py-5 flex flex-col gap-3">
            {config.googleEnabled && (
              <>
                <GoogleButton label="Save with Google" extra={{ token: offer.token, code: offer.code }} />
                <div className="h-px bg-gray-200" />
              </>
            )}
            <p className="text-sm font-semibold text-gray-800">Or create a password for <span className="break-words">{offer.email}</span></p>
            <QuickAccountForm token={offer.token} code={offer.code} googleHint={config.googleEnabled} salonName={config.salonName} showMarketing={!optedIn} onCreated={res => setSaved(res ?? {})} />
            <button type="button" onClick={() => setOfferOpen(false)} className="min-h-10 text-sm font-semibold text-gray-600 hover:text-gray-900">
              {emailed ? "Not now. I'll find it in my email." : 'Not now'}
            </button>
          </div>
        </div>
      ))}

      {/* Already has an online account (booked without signing in): point them to it instead */}
      {!offer && (
        <div className="rounded-3xl bg-pink-50 p-5 flex flex-col gap-3">
          <div>
            <p className="font-semibold text-gray-900">{hasAccount ? 'You already have an online account' : mismatch ? 'Want an online account?' : 'See this booking in your account'}</p>
            <p className="text-sm text-gray-600 mt-0.5">
              {hasAccount
                ? `Log in to see this booking${config.loyalty ? ', your credits' : ''} and your past visits, and to change or cancel in a tap.`
                : mismatch
                  ? 'You may already be a client here. Ask the salon to send you an invite to create your account.'
                  : 'This booking is saved under My Appointments.'}
            </p>
          </div>
          {!mismatch && <Link to="/book/account" className="min-h-12 rounded-full bg-pink-600 text-white font-semibold hover:bg-pink-700 flex items-center justify-center">
            {hasAccount ? 'Log in' : 'My Appointments'}
          </Link>}
        </div>
      )}

      {/* What it costs */}
      <div className="bg-white rounded-3xl border border-gray-200 p-5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-3">Your services</p>
        {result.guests.map(g => (
          <div key={g.index} className={group ? 'mb-2' : ''}>
            {group && <p className="text-xs font-bold text-pink-600 uppercase tracking-wide mb-0.5">{g.name} <span className="normal-case font-medium text-gray-500">· {withText([g])}</span></p>}
            {g.services.map((s, i) => (
              <div key={i} className="flex justify-between gap-3 py-0.5 text-gray-800"><span>{s.name}</span><span className="whitespace-nowrap">{priceText(s.price)}</span></div>
            ))}
          </div>
        ))}
        {taxRate > 0 && (
          <div className="flex justify-between gap-3 text-sm text-gray-500 pt-1">
            <span>Tax ({pct}%)</span>
            <span>{varies ? (result.taxAmount > 0 ? `${fmt(result.taxAmount)} + TBD` : 'TBD') : fmt(result.taxAmount ?? 0)}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 pt-2 mt-1 border-t border-gray-100 font-bold text-gray-900">
          <span>Total, paid at the salon</span><span className="whitespace-nowrap">{totalText(result.total, varies)}</span>
        </div>
      </div>

      <div className="text-center text-sm text-gray-600">
        {config.phone && <p className="mb-1">Questions or running late? Call <a href={`tel:${config.phone.replace(/[^\d+]/g, '')}`} className="font-semibold text-pink-700">{config.phone.replace(/^1 /, '')}</a></p>}
        <p>{config.cutoffHours > 0 ? `Free to cancel or reschedule up to ${config.cutoffHours} hour${config.cutoffHours === 1 ? '' : 's'} before.` : 'Free to cancel or reschedule any time before your visit.'}</p>
        <button type="button" onClick={onAnother} className="mt-1 min-h-10 font-semibold text-pink-700 underline">Book another appointment</button>
      </div>
    </div>
  )
}
