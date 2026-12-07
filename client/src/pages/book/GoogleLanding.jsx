import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { bookingApi, saveSession, saveContact } from './bookingApi.js'

/**
 * Where "Continue with Google" lands. The server puts the new session in the #fragment (never sent to
 * a server or written to a log); we save it, wipe the address bar and open My Appointments.
 */
export default function GoogleLanding() {
  const navigate = useNavigate()
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const s = h.get('s')
    window.history.replaceState(null, '', window.location.pathname)
    if (s && /^[a-f0-9]{64}$/.test(s)) {
      saveSession(s, h.get('r') !== '0')
      if (h.get('b') === 'book') {
        // They were part-way through a booking: fill in their details and go back to it
        bookingApi('account-me', { session: s })
          .then(res => saveContact({ firstName: res.profile.firstName, lastName: res.profile.lastName, phone: res.profile.phone, email: res.profile.email }))
          .catch(() => {})
          .finally(() => navigate('/book?resume=1', { replace: true }))
      } else {
        navigate('/book/account', { replace: true })
      }
    } else {
      navigate('/book/account?google=failed', { replace: true })
    }
  }, [navigate])
  return <div className="min-h-screen flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
}
