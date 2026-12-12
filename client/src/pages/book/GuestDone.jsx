import { useState } from 'react'
import { Link } from 'react-router-dom'
import { UserCheck } from 'lucide-react'
import ConfirmationCard from './ConfirmationCard.jsx'
import { GoogleButton, QuickAccountForm } from './AccountForms.jsx'
import { PointsBar } from './PointsCard.jsx'
import { creditsFor, pointsMessage } from '../../utils/pointsBar.mjs'


/**
 * Confirmation for someone who booked without being signed in: the visit, the booking ID,
 * and a "save it to a free account" card (Google or a password), pushed with the loyalty
 * credits this visit earns while the salon's program is on.
 */
export default function GuestDone({ result, config, offer, emailed, onAnother, optedIn = false, hasAccount = false, mismatch = false, selfIn = true }) {
  const [offerOpen, setOfferOpen] = useState(true)
  const [saved, setSaved] = useState(null) // account-create result once saved
  const pending = result.status === 'pending'
  const earn = config.loyalty ? creditsFor(result.subtotal, config.loyalty.spend) : 0

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <h1 className="book-heading text-3xl sm:text-4xl font-semibold text-gray-900">{pending ? 'Request received' : "You're booked!"}</h1>
        <p className="text-gray-600 mt-1">
          {pending
            ? 'The salon will review your booking and confirm it shortly.'
            : emailed && offer?.email
              ? `We've emailed your confirmation and booking ID to ${offer.email}.`
              : 'Keep your booking ID: you need it to change or cancel online.'}
        </p>
      </div>

      <ConfirmationCard result={result} config={config} credits={earn} selfIn={selfIn} />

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

      <div className="text-center text-sm text-gray-600">
        {config.phone && <p className="mb-1">Questions or running late? Call <a href={`tel:${config.phone.replace(/[^\d+]/g, '')}`} className="font-semibold text-pink-700">{config.phone.replace(/^1 /, '')}</a></p>}
        <p>{config.cutoffHours > 0 ? `Free to cancel or reschedule up to ${config.cutoffHours} hour${config.cutoffHours === 1 ? '' : 's'} before.` : 'Free to cancel or reschedule any time before your visit.'}</p>
        <button type="button" onClick={onAnother} className="mt-1 min-h-10 font-semibold text-pink-700 underline">Book another appointment</button>
      </div>
    </div>
  )
}
