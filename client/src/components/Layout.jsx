import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import {
  ClipboardList, Plus, BarChart2, Users, Settings,
  LogOut, DollarSign, BookOpen, Menu, X, FileSpreadsheet, UserCog, History, Gift
} from 'lucide-react'
import { useState } from 'react'

export default function Layout({ children }) {
  const { user, role, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)

  const isOwner = role === 'owner'
  const isManager = role === 'manager' || isOwner

  const navItems = [
    { to: '/slips/new', label: 'New Entry', icon: Plus },
    { to: '/slips', label: 'Transactions', icon: ClipboardList },
    { to: '/daily-close', label: 'Daily Close', icon: BookOpen },
    ...(isManager ? [{ to: '/payroll', label: 'Payroll', icon: DollarSign }] : []),
    ...(isManager ? [{ to: '/reports', label: 'Reports', icon: BarChart2 }] : []),
    ...(isManager ? [{ to: '/raw-report', label: 'Slip Report', icon: FileSpreadsheet }] : []),
    ...(isManager ? [{ to: '/clients', label: 'Clients', icon: Users }] : []),
    ...(isOwner  ? [{ to: '/staff-settings', label: 'Staff', icon: UserCog }] : []),
    ...(isManager ? [{ to: '/close-history', label: 'History', icon: History }] : []),
    ...(isManager ? [{ to: '/referrals',     label: 'Referrals', icon: Gift }] : []),
    ...(isManager ? [{ to: '/admin/settings', label: 'Admin', icon: Settings }] : []),
  ]

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link to="/slips" className="font-bold text-pink-600 text-lg">Nail POS</Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  location.pathname.startsWith(to)
                    ? 'bg-pink-50 text-pink-700'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <Icon size={15} />
                {label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden md:block text-xs text-gray-400">{user?.email}</span>
            <button
              onClick={handleSignOut}
              className="hidden md:flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 px-2 py-1.5 rounded-lg hover:bg-gray-100"
            >
              <LogOut size={15} />
            </button>
            <button
              onClick={() => setMenuOpen(o => !o)}
              className="md:hidden p-2 rounded-lg hover:bg-gray-100"
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {menuOpen && (
          <div className="md:hidden border-t border-gray-200 bg-white px-4 py-3 flex flex-col gap-1">
            {navItems.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                onClick={() => setMenuOpen(false)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium ${
                  location.pathname.startsWith(to)
                    ? 'bg-pink-50 text-pink-700'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <Icon size={16} />
                {label}
              </Link>
            ))}
            <button
              onClick={handleSignOut}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100 mt-1"
            >
              <LogOut size={16} /> Sign Out
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {children}
      </main>
    </div>
  )
}
