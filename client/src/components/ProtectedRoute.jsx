import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

import { atLeast } from '../utils/roles.js'
import { isBookingHost } from '../utils/bookingHost.js'

export default function ProtectedRoute({ children, requiredRole }) {
  const { user, role, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-400">Loading…</p>
      </div>
    )
  }

  // On a customer booking address (book.…), the public sees the booking page;
  // the staff login is only reached by typing /login.
  // Keeps ?utm_source=… etc. so ad/Google tracking still knows where the visitor came from
  if (!user) return <Navigate to={isBookingHost() ? `/book${location.search}` : '/login'} replace />

  if (requiredRole && !atLeast(role, requiredRole)) {
    return <Navigate to="/slips" replace />
  }

  return children
}
