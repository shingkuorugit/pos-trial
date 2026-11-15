import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, History, LogOut, CalendarPlus } from 'lucide-react'
import { fmt } from '../../utils/calculations.js'
import { formatDateLabel } from '../../utils/schedule.mjs'
import { bookingApi, getSession, clearSession, saveContact } from './bookingApi.js'
import BookShell from './BookShell.jsx'
import { LoginForm } from './AccountForms.jsx'
import { UpcomingCard } from './ManageBooking.jsx'

/** /book/account — signed-in clients: upcoming bookings + full visit history. */
export default function MyAppointments() {
  const [salon, setSalon] = useState(null)
  const [session, setSession] = useState(() => getSession())
  const [data, setData] = useState(null) // { profile, upcoming, history, cutoffHours }
  const [loading, setLoading] = useState(!!getSession())
  const [error, setError] = useState('')
  const [rescheduling, setRescheduling] = useState(null)
  const [notice, setNotice] = useState('')

  useEffect(() => { bookingApi('config').then(setSalon).catch(() => setSalon({})) }, [])

  const load = useCallback(async () => {
    const s = getSession()
    setSession(s)
    if (!s) { setData(null); setLoading(false); return }
    setLoading(true); setError('')
    try {
      const res = await bookingApi('account-me', { session: s })
      setData(res)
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
    <BookShell salonName={salon?.salonName} title="My appointments">
      {loading && (
        <div className="py-16 flex justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
      )}

      {!loading && !session && (
        <div className="flex flex-col gap-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-5">
            <p className="font-semibold text-gray-900 mb-1">Log in</p>
            <p className="text-sm text-gray-600 mb-4">See your upcoming appointments and your visit history.</p>
            <LoginForm onSignedIn={load} />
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
              <p className="text-xs text-gray-500 truncate">{data.profile.email}</p>
            </div>
            <button onClick={logout} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 shrink-0">
              <LogOut size={16} /> Log out
            </button>
          </div>

          {notice && <p className="text-sm text-green-800 bg-green-50 rounded-xl px-3 py-2">{notice}</p>}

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
            {data.history.length === 0 ? (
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
        </div>
      )}
    </BookShell>
  )
}
