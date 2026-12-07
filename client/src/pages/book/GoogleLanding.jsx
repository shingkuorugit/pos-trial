import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { saveSession } from './bookingApi.js'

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
      navigate('/book/account', { replace: true })
    } else {
      navigate('/book/account?google=failed', { replace: true })
    }
  }, [navigate])
  return <div className="min-h-screen flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
}
