import PageTabs from './PageTabs.jsx'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useLoyaltyOn } from '../hooks/useLoyalty.js'
import { atLeast } from '../utils/roles.js'

/** Reports, Bookings, Close history and Slip report share the one "Reports" nav item. */
export function ReportTabs() {
  const { role } = useAuth()
  const { t } = useLanguage()
  const tabs = [
    { to: '/reports?tab=sales', label: t.rt_sales },
    { to: '/reports?tab=bookings', label: t.rt_bookings },
    ...(atLeast(role, 'owner') ? [{ to: '/reports?tab=early', label: t.rt_early }] : []),
    { to: '/close-history', label: t.nav_closeHistory },
    ...(atLeast(role, 'owner') ? [{ to: '/raw-report', label: t.nav_slipReport }] : []),
  ]
  return <PageTabs tabs={tabs} />
}

/** For the owner, Loyalty lives as a tab next to Clients (shown only while the program is on). */
export function ClientTabs() {
  const { role } = useAuth()
  const { t } = useLanguage()
  const loyaltyOn = useLoyaltyOn()
  if (role !== 'owner') return null
  return <PageTabs tabs={[
    { to: '/clients', label: t.nav_clients },
    { to: '/clients/email', label: t.ce_tab },
    { to: '/clients/reviews', label: t.rv_tab },
    { to: '/clients/rebook', label: t.rb_tab },
    ...(loyaltyOn ? [{ to: '/referrals', label: t.nav_loyalty }] : []),
  ]} />
}
