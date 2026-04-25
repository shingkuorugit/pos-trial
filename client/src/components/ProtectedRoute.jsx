import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const HIERARCHY = { owner: 3, manager: 2, tech: 1 }

export default function ProtectedRoute({ children, requiredRole }) {
  const { user, role, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-sm text-gray-400">Loading…</p>
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />

  if (requiredRole && (HIERARCHY[role] ?? 0) < (HIERARCHY[requiredRole] ?? 0)) {
    return <Navigate to="/slips" replace />
  }

  return children
}
