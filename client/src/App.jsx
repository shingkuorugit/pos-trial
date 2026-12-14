import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { LanguageProvider } from './context/LanguageContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Login from './pages/Login'
import StaffJoin from './pages/StaffJoin'
import WalkinGate from './components/WalkinGate.jsx'
import Checkout from './pages/Checkout.jsx'
import CheckoutSettings from './pages/admin/CheckoutSettings.jsx'
import SlipList from './pages/SlipList'
import SlipForm from './pages/SlipForm'
import SlipDetail from './pages/SlipDetail'
import DailyClose from './pages/DailyClose'
import Payroll from './pages/Payroll'
import Activity from './pages/Activity.jsx'
import MySchedule from './pages/MySchedule.jsx'
import Clients from './pages/Clients'
import Reports from './pages/Reports'
import RawSlipReport from './pages/RawSlipReport'
import Services from './pages/admin/Services'
import AdminSettings from './pages/admin/Settings'
import StaffSettings from './pages/StaffSettings'
import DailyCloseHistory from './pages/DailyCloseHistory'
import Referrals from './pages/Referrals'
import GiftCards from './pages/GiftCards'
import AdminGuard from './components/AdminGuard'
import AppointmentSettings from './pages/admin/AppointmentSettings'
import TechProfile from './pages/admin/TechProfile'
import Shifts from './pages/admin/Shifts'
import Calendar from './pages/Calendar'
import BookingPage from './pages/book/BookingPage'
import ManageBooking from './pages/book/ManageBooking'
import MyAppointments from './pages/book/MyAppointments'
import GoogleLanding from './pages/book/GoogleLanding'
import LegalPage from './pages/book/LegalPage'
import Unsubscribe from './pages/book/Unsubscribe'
import JoinAccount from './pages/book/JoinAccount'
import ClaimCredits from './pages/book/ClaimCredits'
import { ForgotPassword, ResetPassword } from './pages/book/PasswordReset'
import VerifyLink from './pages/book/VerifyLink'
import WaitlistOffer from './pages/book/WaitlistOffer'
import SelfCheckin from './pages/book/SelfCheckin'
import ClientReviews from './pages/ClientReviews'
import ClientRebook from './pages/ClientRebook'
import Today from './pages/Today.jsx'
import Branding from './pages/admin/Branding.jsx'
import RotationSettings from './pages/admin/RotationSettings.jsx'
import LegalSettings from './pages/admin/LegalSettings'
import ClientEmail from './pages/ClientEmail'
import { useAuth } from './context/AuthContext'
import { isFrontDesk } from './utils/roles.js'

// Home: front desk (reception, manager, owner) lands on Today; techs on their slips.
function HomeRedirect() {
  const { role } = useAuth()
  return <Navigate to={isFrontDesk(role) ? '/today' : '/slips'} replace />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Emailed staff invite: choose a password (no login yet) */}
      <Route path="/join" element={<StaffJoin />} />
      <Route path="/reset" element={<StaffJoin reset />} />
      {/* Public customer pages: no staff login */}
      <Route path="/book" element={<BookingPage />} />
      <Route path="/book/manage" element={<ManageBooking />} />
      <Route path="/book/account" element={<MyAppointments />} />
      <Route path="/book/google" element={<GoogleLanding />} />
      <Route path="/book/privacy" element={<LegalPage doc="privacy" />} />
      <Route path="/book/terms" element={<LegalPage doc="terms" />} />
      <Route path="/book/unsubscribe" element={<Unsubscribe />} />
      <Route path="/book/join" element={<JoinAccount />} />
      <Route path="/book/claim" element={<ClaimCredits />} />
      <Route path="/book/forgot" element={<ForgotPassword />} />
      <Route path="/book/reset" element={<ResetPassword />} />
      <Route path="/book/verify" element={<VerifyLink />} />
      <Route path="/book/waitlist" element={<WaitlistOffer />} />
      <Route path="/checkin" element={<SelfCheckin />} />
      <Route
        path="/*"
        element={
          <ProtectedRoute>
            <Layout>
              <Routes>
                <Route path="/" element={<HomeRedirect />} />
                <Route
                  path="/today"
                  element={<ProtectedRoute requiredRole="receptionist"><Today /></ProtectedRoute>}
                />
                <Route path="/calendar" element={<Calendar />} />
                <Route path="/checkout" element={<WalkinGate><Checkout /></WalkinGate>} />
                <Route path="/slips" element={<SlipList />} />
                <Route path="/slips/new" element={<SlipForm />} />
                <Route path="/slips/:id" element={<SlipDetail />} />
                <Route path="/slips/:id/edit" element={<SlipForm />} />
                <Route
                  path="/daily-close"
                  element={<ProtectedRoute requiredRole="receptionist"><DailyClose /></ProtectedRoute>}
                />
                <Route
                  path="/close-history"
                  element={<ProtectedRoute requiredRole="manager"><DailyCloseHistory /></ProtectedRoute>}
                />
                <Route path="/gift-cards" element={<ProtectedRoute requiredRole="manager"><GiftCards /></ProtectedRoute>} />
                <Route
                  path="/referrals"
                  element={<ProtectedRoute requiredRole="receptionist"><Referrals /></ProtectedRoute>}
                />
                <Route path="/my-schedule" element={<MySchedule />} />
                <Route
                  path="/staff-hours"
                  element={<ProtectedRoute requiredRole="receptionist"><Shifts /></ProtectedRoute>}
                />
                <Route
                  path="/activity"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><Activity /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/payroll"
                  element={<ProtectedRoute requiredRole="owner"><Payroll /></ProtectedRoute>}
                />
                <Route
                  path="/reports"
                  element={<ProtectedRoute requiredRole="manager"><Reports /></ProtectedRoute>}
                />
                <Route
                  path="/clients"
                  element={<ProtectedRoute requiredRole="owner"><Clients /></ProtectedRoute>}
                />
                <Route
                  path="/clients/rebook"
                  element={<ProtectedRoute requiredRole="owner"><ClientRebook /></ProtectedRoute>}
                />
                <Route
                  path="/clients/reviews"
                  element={<ProtectedRoute requiredRole="owner"><ClientReviews /></ProtectedRoute>}
                />
                <Route
                  path="/clients/email"
                  element={<ProtectedRoute requiredRole="owner"><ClientEmail /></ProtectedRoute>}
                />
                <Route
                  path="/raw-report"
                  element={<ProtectedRoute requiredRole="owner"><RawSlipReport /></ProtectedRoute>}
                />
                <Route
                  path="/admin/services"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><Services /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/techs"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><StaffSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/logins"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><StaffSettings section="logins" /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/techs/:id"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><TechProfile /></AdminGuard></ProtectedRoute>}
                />
                {/* Staff hours and Admin -> Shifts were the same page: one page now. */}
                <Route path="/admin/shifts" element={<Navigate to="/staff-hours" replace />} />
                <Route
                  path="/admin/appointments"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><AppointmentSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/emails"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><AdminSettings section="emails" /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/checkout"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><CheckoutSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/security"
                  element={<Navigate to="/admin/logins" replace />}
                />
                <Route
                  path="/admin/legal"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><LegalSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/rotation"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><RotationSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/branding"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><Branding /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/loyalty"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><AdminSettings section="loyalty" /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/admin/settings"
                  element={<ProtectedRoute requiredRole="owner"><AdminGuard><AdminSettings /></AdminGuard></ProtectedRoute>}
                />
                <Route
                  path="/staff-settings"
                  element={<Navigate to="/admin/techs" replace />}
                />
              </Routes>
            </Layout>
          </ProtectedRoute>
        }
      />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <LanguageProvider>
          <AppRoutes />
        </LanguageProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
