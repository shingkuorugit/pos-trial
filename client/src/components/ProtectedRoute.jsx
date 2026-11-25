import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

import { atLeast } from '../utils/roles.js'
import { isBookingHost } from '../utils/bookingHost.js'

export default function ProtectedRoute({ children, requiredRole }) {
  const { user, role, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-400">Loading…</p>
      </div>
    )
  }

  // On a customer booking address (book.…), the public sees the booking page;
  // the staff login is only reached by typing /login.
  if (!user) return <Navigate to={isBookingHost() ? '/book' : '/login'} replace />

  if (requiredRole && !atLeast(role, requiredRole)) {
    return <Navigate to="/slips" replace />
  }

  return children
}
