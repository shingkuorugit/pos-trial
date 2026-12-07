import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, History, LogOut, CalendarPlus, Star, Mail, KeyRound, Check, MessageSquare, Settings, ChevronDown, Gift } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel } from '../../utils/schedule.mjs'
import { bookingApi, getSession, clearSession, saveContact, saveFavouriteTechs } from './bookingApi.js'
import BookShell from './BookShell.jsx'
import { LoginForm, PasswordInput, PASSWORD_MIN } from './AccountForms.jsx'
import TechAvatar from './TechAvatar.jsx'

const MAX_FAVOURITES = 3

/** Preferred techs, marketing consent and password (migration 032). */
function ProfileSection({ data, onProfile, onSignedOut }) {
  const { profile, techs = [] } = data
  // Edits stay on screen until "Save changes"
  const [favs, setFavs] = useState(profile.preferredTechIds ?? [])
  const [optIn, setOptIn] = useState(!!profile.marketingOptIn)
  const [note, setNote] = useState(profile.clientNotes ?? '')
  const [showSettings, setShowSettings] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x))
  const dirty = !sameSet(favs, profile.preferredTechIds ?? []) || optIn !== !!profile.marketingOptIn || note.trim() !== (profile.clientNotes ?? '').trim()

  // Warn before leaving the page with unsaved changes
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function save() {
    setSaving(true); setSaved(false); setError('')
    try {
      const res = await bookingApi('account-update', { session: getSession(), preferredTechIds: favs, marketingOptIn: optIn, clientNotes: note })
      onProfile(res.profile)
      setFavs(res.profile.preferredTechIds ?? []); setOptIn(!!res.profile.marketingOptIn); setNote(res.profile.clientNotes ?? '')
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function discard() {
    setFavs(profile.preferredTechIds ?? []); setOptIn(!!profile.marketingOptIn); setNote(profile.clientNotes ?? ''); setError('')
  }

  function toggleTech(id) {
    setSaved(false); setError('')
    const next = favs.includes(id) ? favs.filter(x => x !== id) : [...favs, id]
    if (next.length > MAX_FAVOURITES) { setError(`You can pick up to ${MAX_FAVOURITES} favourites.`); return }
    setFavs(next)
  }

  return (
    <section>
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2">My profile</h2>
      <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        {/* Preferred techs */}
        <div className="p-4">
          <p className="font-medium text-gray-900 flex items-center gap-1.5"><Star size={16} className="text-pink-600" /> Favourite professionals</p>
          <p className="text-xs text-gray-500 mt-0.5 mb-3">They'll show first when you book. Pick up to {MAX_FAVOURITES}.</p>
          {techs.length === 0 ? (
            <p className="text-sm text-gray-400">No professionals available online right now.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {techs.map(t => {
                const on = favs.includes(t.id)
                return (
                  <button key={t.id} type="button" disabled={saving} onClick={() => toggleTech(t.id)} aria-pressed={on}
                    className={`flex items-center gap-1.5 rounded-full border pl-1 pr-3 py-1 text-sm transition-colors disabled:opacity-60 ${on ? 'border-pink-500 bg-pink-50 text-pink-800 font-semibold' : 'border-gray-200 text-gray-700 hover:border-gray-300'}`}>
                    <span className="relative">
                      <TechAvatar name={t.name} photoUrl={t.photoUrl} color={t.color} size="w-6 h-6 text-xs" />
                      {on && <Star size={10} className="absolute -right-1 -bottom-1 fill-pink-600 text-pink-600 bg-white rounded-full" />}
                    </span>
                    {t.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Notes for staff: special requests that stay on the client's profile */}
        <div className="p-4">
          <label htmlFor="client-note" className="font-medium text-gray-900 flex items-center gap-1.5"><MessageSquare size={16} className="text-pink-600" /> Notes for staff</label>
          <p className="text-xs text-gray-500 mt-0.5 mb-2">Anything we should know — allergies, preferences, special requests. It stays on your profile.</p>
          <textarea id="client-note" rows={3} maxLength={500} value={note} disabled={saving}
            onChange={e => { setNote(e.target.value); setSaved(false) }}
            placeholder="e.g. Sensitive to strong smells; prefer a quiet seat"
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500" />
        </div>

        {/* Marketing consent (CASL: unticked by default, client's own choice) */}
        <div className="p-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 mt-1 accent-pink-600" checked={optIn}
              disabled={saving} onChange={e => { setOptIn(e.target.checked); setSaved(false) }} />
            <span>
              <span className="font-medium text-gray-900 flex items-center gap-1.5"><Mail size={16} className="text-pink-600" /> Send me offers and news</span>
              <span className="block text-xs text-gray-500 mt-0.5">
                Occasional emails about promotions and openings at {profile.email}. You can turn this off any time.
              </span>
            </span>
          </label>
        </div>

        {/* Save / discard */}
        <div className="p-4 flex items-center gap-2">
          {dirty ? (
            <>
              <button type="button" onClick={discard} disabled={saving}
                className="border border-gray-300 rounded-xl px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                Discard
              </button>
              <button type="button" onClick={save} disabled={saving}
                className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60 flex items-center justify-center gap-2">
                {saving && <Loader2 size={16} className="animate-spin" />} Save changes
              </button>
            </>
          ) : (
            <p className="flex-1 text-sm text-center py-2.5 flex items-center justify-center gap-1.5 text-gray-400">
              {saved ? <><Check size={15} className="text-green-600" /><span className="text-green-700">Changes saved</span></> : 'No unsaved changes'}
            </p>
          )}
        </div>

      </div>

      {/* Rarely needed: kept out of the way, one tap to open */}
      <button type="button" onClick={() => setShowSettings(o => !o)} aria-expanded={showSettings}
        className="mt-3 w-full flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50">
        <span className="flex items-center gap-1.5"><Settings size={16} className="text-gray-500" /> Account settings</span>
        <ChevronDown size={16} className={`text-gray-400 transition-transform ${showSettings ? 'rotate-180' : ''}`} />
      </button>
      {showSettings && (
        <div className="mt-2 bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
          {data.emailEnabled && data.profile.hasPassword !== false && <ChangeEmail onChanged={onProfile} />}
          {data.profile.hasPassword !== false && <ChangePassword />}
          <AccountPrivacy data={data} onSignedOut={onSignedOut} />
        </div>
      )}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mt-2">{error}</p>}
    </section>
  )
}

function ChangePassword() {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (next.length < PASSWORD_MIN) return setError(`Please use at least ${PASSWORD_MIN} characters.`)
    if (next !== confirm) return setError("The new passwords don't match.")
    setBusy(true)
    try {
      await bookingApi('account-password', { session: getSession(), currentPassword: current, newPassword: next })
      setDone(true); setOpen(false); setCurrent(''); setNext(''); setConfirm('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="p-4">
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setDone(false) }} className="font-medium text-gray-900 flex items-center gap-1.5 hover:text-pink-700">
          <KeyRound size={16} className="text-pink-600" /> Change password
        </button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-2.5">
          <p className="font-medium text-gray-900 flex items-center gap-1.5"><KeyRound size={16} className="text-pink-600" /> Change password</p>
          <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" placeholder="Current password" />
          <PasswordInput value={next} onChange={setNext} autoComplete="new-password" placeholder={`New password (${PASSWORD_MIN}+ characters)`} />
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Type the new password again" />
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setError('') }} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Cancel</button>
            <button type="submit" disabled={busy} className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">
              {busy ? 'Saving…' : 'Save password'}
            </button>
          </div>
        </form>
      )}
      {done && <p className="text-xs text-green-700 mt-2 flex items-center gap-1"><Check size={13} /> Password changed. Other devices have been signed out.</p>}
    </div>
  )
}
import { UpcomingCard } from './ManageBooking.jsx'
import { VerifyEmailCard, ChangeEmail, AccountPrivacy } from './AccountSecurity.jsx'

const GOOGLE_PROBLEMS = {
  off: 'Google sign-in is not available right now. Please log in with your email and password.',
  busy: 'Too many attempts. Please try again in a little while.',
  expired: 'That sign-in took too long or was opened in another browser. Please try again.',
  cancelled: 'Google sign-in was cancelled.',
  taken: 'That email is already linked to a different Google account. Please call the salon.',
  failed: 'Google sign-in did not work. Please try again, or log in with your email and password.',
}

/** /book/account — signed-in clients: upcoming bookings + full visit history. */
export default function MyAppointments() {
  const [salon, setSalon] = useState(null)
  const [session, setSession] = useState(() => getSession())
  const [data, setData] = useState(null) // { profile, upcoming, history, cutoffHours }
  const [loading, setLoading] = useState(!!getSession())
  const [error, setError] = useState('')
  const [rescheduling, setRescheduling] = useState(null)
  const [notice, setNotice] = useState('')
  const [params] = useSearchParams()
  const googleProblem = GOOGLE_PROBLEMS[params.get('google')] ?? ''

  useEffect(() => { bookingApi('config').then(setSalon).catch(() => setSalon({})) }, [])

  const load = useCallback(async () => {
    const s = getSession()
    setSession(s)
    if (!s) { setData(null); setLoading(false); return }
    setLoading(true); setError('')
    try {
      const res = await bookingApi('account-me', { session: s })
      setData(res)
      saveFavouriteTechs(res.profile.preferredTechIds)
      // Pre-fill the booking form on this device
      saveContact({ firstName: res.profile.firstName, lastName: res.profile.lastName, phone: res.profile.phone, email: res.profile.email })
    } catch (err) {
      if (err.code === 'SIGNED_OUT') { clearSession(); setSession(null); setData(null) } else setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function logout() {
    const s = getSession()
    clearSession(); setSession(null); setData(null)
    if (s) bookingApi('account-logout', { session: s }).catch(() => {})
  }

  function replaceUpcoming(token, next) {
    setData(d => ({ ...d, upcoming: next ? d.upcoming.map(u => (u.token === token ? next : u)) : d.upcoming.filter(u => u.token !== token) }))
  }

  return (
    <BookShell salonName={salon?.salonName} brand={salon?.brand} gtmId={salon?.tracking?.gtmId} title="My Appointments">
      {loading && (
        <div className="py-16 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
      )}

      {!loading && !session && (
        <div className="flex flex-col gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-5">
            <p className="font-semibold text-gray-900 mb-1">Log in</p>
            <p className="text-sm text-gray-600 mb-4">See your upcoming appointments and your visit history.</p>
            {googleProblem && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mb-3">{googleProblem}</p>}
            <LoginForm onSignedIn={load} googleEnabled={!!salon?.googleEnabled} />
          </div>
          <div className="bg-pink-50 rounded-2xl p-4 text-sm text-pink-900">
            <b>No account yet?</b> You can create one right after you <Link to="/book" className="font-semibold underline">book</Link>,
            or from <Link to="/book/manage" className="font-semibold underline">Manage booking</Link> by looking up an upcoming booking with its booking ID.
          </div>
        </div>
      )}

      {!loading && session && error && (
        <div className="bg-red-50 text-red-700 rounded-2xl p-4 text-sm">
          {error} <button onClick={load} className="underline font-medium ml-1">Try again</button>
        </div>
      )}

      {!loading && data && (
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-lg font-bold text-gray-900 truncate">Hi {data.profile.firstName || data.profile.name}</p>
              <p className="text-xs text-gray-500 truncate">{data.profile.email}{data.profile.emailVerified && <span className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-green-700"><Check size={11} /> Verified</span>}</p>
            </div>
            <button onClick={logout} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 shrink-0">
              <LogOut size={16} /> Log out
            </button>
          </div>

          {data.loyalty && (
            <div className="bg-white rounded-2xl border border-gray-200 px-4 py-3 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-sm font-medium text-gray-900"><Gift size={16} className="text-pink-600" /> Loyalty credits</span>
              <span className="text-right">
                <span className="text-lg font-bold text-gray-900">{data.loyalty.credits}</span>
                {data.loyalty.value > 0 && data.loyalty.credits > 0 && <span className="block text-xs text-green-700">worth {fmt(data.loyalty.credits * data.loyalty.value)} off</span>}
              </span>
            </div>
          )}

          {notice && <p className="text-sm text-green-800 bg-green-50 rounded-xl px-3 py-2">{notice}</p>}

          {data.emailEnabled && !data.profile.emailVerified && (
            <VerifyEmailCard email={data.profile.email} onVerified={profile => { setData(d => ({ ...d, profile, historyLocked: false })); load() }} />
          )}

          <section>
            <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2">Upcoming</h2>
            {data.upcoming.length === 0 && (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-sm text-gray-500">
                No upcoming appointments.
              </div>
            )}
            <div className="flex flex-col gap-3">
              {data.upcoming.map(b => (
                <UpcomingCard
                  key={b.token}
                  booking={b}
                  cutoffHours={data.cutoffHours}
                  salon={salon}
                  rescheduling={rescheduling === b.token}
                  onStartReschedule={() => { setRescheduling(b.token); setNotice('') }}
                  onCancelReschedule={() => setRescheduling(null)}
                  onRescheduled={next => { replaceUpcoming(b.token, next); setRescheduling(null); setNotice('Your booking has been moved.') }}
                  onCancelled={() => { replaceUpcoming(b.token, null); setNotice('Your booking has been cancelled.') }}
                />
              ))}
            </div>
            <Link to="/book" className="mt-3 w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 flex items-center justify-center gap-2">
              <CalendarPlus size={18} /> Book an appointment
            </Link>
          </section>

          <section>
            <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5"><History size={14} /> Visit history</h2>
            {data.historyLocked ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-sm text-gray-500">
                Verify your email above to see your past visits.
              </div>
            ) : data.history.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-200 p-6 text-center text-sm text-gray-500">
                Your past visits will show here.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
                {data.history.map((v, i) => (
                  <div key={i} className="px-4 py-3 flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900">{formatDateLabel(v.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {v.services.map(s => (s.tech ? `${s.name} (${s.tech})` : s.name)).join(', ')}
                      </p>
                    </div>
                    <span className="text-sm text-gray-700 whitespace-nowrap">{fmt(v.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <ProfileSection data={data} onSignedOut={() => { clearSession(); setSession(null); setData(null) }} onProfile={profile => { setData(d => ({ ...d, profile })); saveFavouriteTechs(profile.preferredTechIds) }} />
        </div>
      )}
    </BookShell>
  )
}
