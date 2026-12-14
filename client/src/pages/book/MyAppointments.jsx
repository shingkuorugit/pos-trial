import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, CalendarPlus, KeyRound, Check, ChevronRight } from 'lucide-react'
import { bookingApi, getSession, clearSession, saveContact, saveFavouriteTechs } from './bookingApi.js'
import BookShell from './BookShell.jsx'
import { LoginForm, PasswordInput, PASSWORD_MIN } from './AccountForms.jsx'
import { displayPhone } from '../../utils/phone.mjs'
import { RefreshCard, WelcomeCard, RewardsCard, RecentVisits, NextVisitCard } from './AccountHome.jsx'

/** Notes for staff, offers by email (instant) and the rarely needed account settings. */
function Preferences({ data, onProfile, onSignedOut }) {
  const { profile } = data
  const [open, setOpen] = useState(null) // 'notes' | 'settings' | null
  const [note, setNote] = useState(profile.clientNotes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(patch, after) {
    setBusy(true); setError('')
    try {
      const res = await bookingApi('account-update', { session: getSession(), ...patch })
      onProfile(res.profile)
      after?.()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const row = 'w-full flex items-center justify-between gap-3 px-5 py-4 text-left'
  return (
    <section>
      <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">Preferences</h2>
      <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        <div>
          <button type="button" onClick={() => { setOpen(o => (o === 'notes' ? null : 'notes')); setNote(profile.clientNotes ?? '') }} className={row} aria-expanded={open === 'notes'}>
            <span className="min-w-0">
              <span className="block font-medium text-gray-900">Notes for staff</span>
              <span className="block text-sm text-gray-500 truncate">{profile.clientNotes || 'Add allergies or preferences'}</span>
            </span>
            <ChevronRight size={18} className={`text-gray-400 shrink-0 transition-transform ${open === 'notes' ? 'rotate-90' : ''}`} />
          </button>
          {open === 'notes' && (
            <div className="px-5 pb-4">
              <textarea rows={3} maxLength={500} value={note} disabled={busy} onChange={e => setNote(e.target.value)}
                placeholder="e.g. Sensitive to strong smells; prefer a quiet seat"
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500" />
              <div className="flex gap-2 mt-2">
                <button type="button" onClick={() => setOpen(null)} className="flex-1 border border-gray-300 rounded-xl py-2.5 text-sm font-medium text-gray-700">Cancel</button>
                <button type="button" disabled={busy} onClick={() => save({ clientNotes: note }, () => setOpen(null))}
                  className="flex-1 bg-pink-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-pink-700 disabled:opacity-60">Save note</button>
              </div>
            </div>
          )}
        </div>

        {/* Marketing consent (CASL: the client's own choice, off until they turn it on) */}
        <div className={row}>
          <span className="min-w-0">
            <span className="block font-medium text-gray-900">Offers & news by email</span>
            <span className="block text-sm text-gray-500">{profile.marketingOptIn ? `On · sent to ${profile.email}` : 'Off · promotions and news from the salon'}</span>
          </span>
          <button type="button" disabled={busy} onClick={() => save({ marketingOptIn: !profile.marketingOptIn })}
            className="shrink-0 text-sm font-semibold text-pink-700 hover:underline disabled:opacity-60">
            {profile.marketingOptIn ? 'Turn off' : 'Turn on'}
          </button>
        </div>

        <div>
          <button type="button" onClick={() => setOpen(o => (o === 'settings' ? null : 'settings'))} className={row} aria-expanded={open === 'settings'}>
            <span className="min-w-0">
              <span className="block font-medium text-gray-900">Account settings</span>
              <span className="block text-sm text-gray-500">{profile.hasPassword === false ? 'Your details, data, delete account' : 'Your details, password, data'}</span>
            </span>
            <ChevronRight size={18} className={`text-gray-400 shrink-0 transition-transform ${open === 'settings' ? 'rotate-90' : ''}`} />
          </button>
          {open === 'settings' && (
            <div className="border-t border-gray-100 divide-y divide-gray-100">
              <YourDetails profile={profile} emailEnabled={!!data.emailEnabled} busy={busy} onSaveBirthday={b => save({ birthday: b })} />
              {data.emailEnabled && profile.hasPassword !== false && <ChangeEmail onChanged={onProfile} />}
              {profile.hasPassword !== false && <ChangePassword />}
              <AccountPrivacy data={data} onSignedOut={onSignedOut} />
            </div>
          )}
        </div>
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2 mt-2">{error}</p>}
    </section>
  )
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const birthdayText = b => (/^\d{2}-\d{2}$/.test(b ?? '') ? `${MONTHS[Number(b.slice(0, 2)) - 1]} ${Number(b.slice(3))}` : '')

/** What the salon has on file (name, email, phone: staff change these) plus the client's own birthday. */
function YourDetails({ profile, emailEnabled, busy, onSaveBirthday }) {
  const [editing, setEditing] = useState(false)
  const [mm, setMm] = useState('')
  const [dd, setDd] = useState('')
  const row = 'flex gap-3 text-sm py-1'
  const input = 'border border-gray-300 rounded-xl px-3 py-2 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'
  function startEdit() {
    setMm(profile.birthday ? String(Number(profile.birthday.slice(0, 2))) : '')
    setDd(profile.birthday ? String(Number(profile.birthday.slice(3))) : '')
    setEditing(true)
  }
  const value = mm && dd ? `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : ''
  return (
    <div className="p-4">
      <p className="font-medium text-gray-900 mb-1">Your details</p>
      <div className={row}><span className="w-20 shrink-0 text-gray-500">Name</span><span className="text-gray-900">{profile.name}</span></div>
      <div className={row}><span className="w-20 shrink-0 text-gray-500">Email</span><span className="text-gray-900 min-w-0"><span className="break-all">{profile.email}</span> <EmailStatus verified={!!profile.emailVerified} emailEnabled={emailEnabled} /></span></div>
      <div className={row}><span className="w-20 shrink-0 text-gray-500">Phone</span><span className="text-gray-900">{profile.phone ? displayPhone(profile.phone) : 'Not on file'}</span></div>
      <div className={row}>
        <span className="w-20 shrink-0 text-gray-500">Birthday</span>
        {!editing ? (
          <span className="flex-1 flex items-center justify-between gap-3">
            <span className="text-gray-900">{birthdayText(profile.birthday) || 'Not added'}</span>
            <button type="button" onClick={startEdit} className="shrink-0 font-semibold text-pink-700 hover:underline">{profile.birthday ? 'Change' : 'Add'}</button>
          </span>
        ) : (
          <span className="flex-1 flex flex-col gap-2">
            <span className="flex gap-2">
              <select value={mm} onChange={e => { setMm(e.target.value); setDd('') }} className={`${input} flex-1`} aria-label="Birthday month">
                <option value="">Month</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <select value={dd} onChange={e => setDd(e.target.value)} disabled={!mm} className={`${input} w-24`} aria-label="Birthday day">
                <option value="">Day</option>
                {Array.from({ length: mm ? DAYS_IN[Number(mm) - 1] : 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </span>
            <span className="flex gap-2">
              <button type="button" onClick={() => setEditing(false)} className="flex-1 border border-gray-300 rounded-xl py-2 text-sm font-medium text-gray-700">Cancel</button>
              {profile.birthday && <button type="button" disabled={busy} onClick={() => { onSaveBirthday(''); setEditing(false) }} className="flex-1 border border-gray-300 rounded-xl py-2 text-sm font-medium text-gray-700">Remove</button>}
              <button type="button" disabled={busy || !value} onClick={() => { onSaveBirthday(value); setEditing(false) }} className="flex-1 bg-pink-600 text-white rounded-xl py-2 text-sm font-semibold disabled:opacity-50">Save</button>
            </span>
          </span>
        )}
      </div>
      <p className="text-xs text-gray-500 mt-1">To change your name or phone number, please ask the salon. Month and day only, no year.</p>
    </div>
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
import { VerifyEmailCard, EmailStatus, ChangeEmail, AccountPrivacy } from './AccountSecurity.jsx'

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
    <BookShell salonName={salon?.salonName} brand={salon?.brand} gtmId={salon?.tracking?.gtmId} title="My Appointments"
      footer={!loading && data && salon?.enabled !== false ? (
        <Link to="/book" className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 flex items-center justify-center gap-2">
          <CalendarPlus size={18} /> Book an appointment
        </Link>
      ) : null}>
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

      {!loading && data && (() => {
        const welcome = !data.historyLocked && data.history.length === 0 && data.upcoming.length === 0
        const onProfile = profile => { setData(d => ({ ...d, profile })); saveFavouriteTechs(profile.preferredTechIds) }
        return (
          <div className="flex flex-col gap-5">
            <div>
              <h1 className="book-heading text-4xl font-semibold text-gray-900 truncate">Hi {data.profile.firstName || data.profile.name}</h1>
              <p className="text-gray-500 mt-1">{welcome ? "Your account is ready. Let's get you booked." : 'Good to see you again.'}</p>
              <p className="text-sm text-gray-500 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-all">{data.profile.email}</span> <EmailStatus verified={!!data.profile.emailVerified} emailEnabled={!!data.emailEnabled} /></p>
            </div>

            {notice && <p className="text-sm text-green-800 bg-green-50 rounded-xl px-3 py-2">{notice}</p>}

            {data.emailEnabled && !data.profile.emailVerified && (
              <VerifyEmailCard email={data.profile.email} onVerified={profile => { setData(d => ({ ...d, profile, historyLocked: false })); load() }} />
            )}

            {data.upcoming.length > 0 && (
              <NextVisitCard
                key={data.upcoming[0].token + data.upcoming[0].date + data.upcoming[0].start}
                booking={data.upcoming[0]}
                salon={salon}
                cutoffHours={data.cutoffHours}
                onRescheduled={next => { replaceUpcoming(data.upcoming[0].token, next); setNotice('Your booking has been moved.') }}
                onCancelled={() => { replaceUpcoming(data.upcoming[0].token, null); setNotice('Your booking has been cancelled.') }}
              />
            )}

            {data.upcoming.length > 1 && (
              <section>
                <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-[0.12em] mb-2 px-1">Also coming up</h2>
                <div className="flex flex-col gap-3">
                  {data.upcoming.slice(1).map(b => (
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
              </section>
            )}

            {welcome ? <WelcomeCard loyalty={data.loyalty} /> : data.upcoming.length === 0 && <RefreshCard data={data} salon={salon} />}
            <RewardsCard loyalty={data.loyalty} upcoming={data.upcoming} salonName={salon?.salonName} />
            <RecentVisits data={data} salon={salon} />
            <Preferences data={data} onSignedOut={() => { clearSession(); setSession(null); setData(null) }} onProfile={onProfile} />

            <button onClick={logout} className="self-center text-sm text-gray-500 underline hover:text-gray-800">Log out</button>
          </div>
        )
      })()}
    </BookShell>
  )
}
