import { Navigate } from 'react-router-dom'
import { useWalkinOn } from '../hooks/useWalkin.js'

/** Shows its children only while the walk-in checkout is switched on; otherwise goes home. */
export default function WalkinGate({ children }) {
  const on = useWalkinOn()
  if (on === null) return null
  return on ? children : <Navigate to="/" replace />
}
