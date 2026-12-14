import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase.js'
import { db } from '../lib/db.js'
import {
  ClipboardList, Plus, BarChart2, Users, LogOut, DollarSign, BookOpen, Menu, X, Gift, Home, Lock,
  CalendarDays, CalendarClock, Clock3, Store, Scissors, UserCog, Globe, Mail, ShieldCheck, History,
  ChevronsLeft, ChevronsRight, Palette, Scale, ShoppingBag, ListOrdered,
} from 'lucide-react'
import { useState, useEffect, useRef, useCallback } from 'react'
import { isFrontDesk } from '../utils/roles.js'
import { useLoyaltyOn, LOYALTY_EVENT } from '../hooks/useLoyalty.js'
import { ReviewMark } from './SetupReview.jsx'
import { useSetupReview } from '../hooks/useSetupReview.js'
import { useCloseStatus } from '../hooks/useCloseStatus.js'
import { Toaster } from './Toast.jsx'
import SettingsSearch from './SettingsSearch.jsx'
import LanguageToggle from './LanguageToggle.jsx'
import WalkinVersion from './WalkinVersion.jsx'
import { useWalkinOn } from '../hooks/useWalkin.js'
import { useGiftCardsOn } from '../hooks/useGiftCards.js'
import { useIdleSignOut } from '../hooks/useIdleSignOut.js'
import { brandFromSettings } from '../utils/branding.mjs'
import { applyBranding, BRAND_EVENT } from '../utils/applyBranding.js'

const INACTIVITY_MS = 60 * 60 * 1000 // 1 hour

export default function Layout({ children }) {
  const { user, role, signOut, techId } = useAuth()
  const { t } = useLanguage()
  const giftOn = useGiftCardsOn() === true   // gift cards switched on (Admin → Checkout & payments)
  const walkinOn = useWalkinOn() === true   // big-button checkout switched on (Admin → Settings)
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)

  const isOwner = role === 'owner'
  useIdleSignOut()
  const isManager = role === 'manager' || isOwner
  const loyaltyOn = useLoyaltyOn()
  const setupReview = useSetupReview() // ⚠ after an appointment import (owner only)
  const closeIssues = useCloseStatus(isFrontDesk(role)) // past days with sales but no daily close -> red badge

  // Google Tag Manager only belongs on the public booking pages. If it was loaded
  // earlier in this tab (staff opened /book, then came back), reload to drop it.
  useEffect(() => { if (window.__bookGtm) window.location.reload() }, [])

  // Salon name (Admin → Settings) in the header and browser tab; refreshes when settings are saved
  const [salonName, setSalonName] = useState('')
  useEffect(() => {
    let alive = true
    const refresh = () => db.getSettings().then(s => {
      if (!alive) return
      setSalonName(String(s.salon_name ?? '').trim())
      // Salon colours + font (Admin → Branding), unless the owner kept them to the booking site
      const brand = brandFromSettings(s)
      applyBranding(brand.staff ? { color: brand.color, font: brand.font } : null, 'staff')
    }).catch(() => {})
    refresh()
    window.addEventListener(LOYALTY_EVENT, refresh)
    window.addEventListener(BRAND_EVENT, refresh)
    return () => { alive = false; window.removeEventListener(LOYALTY_EVENT, refresh); window.removeEventListener(BRAND_EVENT, refresh) }
  }, [])
  useEffect(() => { document.title = salonName || 'Nail POS' }, [salonName])

  // ── Inactivity lock ────────────────────────────────────────────────────────
  const [locked,       setLocked]       = useState(false)
  const [otpSent,      setOtpSent]      = useState(false)
  const [otpCode,      setOtpCode]      = useState('')
  const [otpSending,   setOtpSending]   = useState(false)
  const [otpVerifying, setOtpVerifying] = useState(false)
  const [otpError,     setOtpError]     = useState('')
  const timerRef  = useRef(null)
  const codeRef   = useRef(null)

  const lock = useCallback(() => {
    setLocked(true)
    setOtpSent(false)
    setOtpCode('')
    setOtpError('')
  }, [])

  const resetTimer = useCallback(() => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(lock, INACTIVITY_MS)
  }, [lock])

  useEffect(() => {
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']
    events.forEach(e => window.addEventListener(e, resetTimer, { passive: true }))
    resetTimer()
    return () => {
      events.forEach(e => window.removeEventListener(e, resetTimer))
      clearTimeout(timerRef.current)
    }
  }, [resetTimer])

  // Auto-focus the code input when the OTP screen appears
  useEffect(() => {
    if (otpSent) codeRef.current?.focus()
  }, [otpSent])

  async function sendOtp() {
    setOtpSending(true)
    setOtpError('')
    const { error } = await supabase.auth.signInWithOtp({
      email: user.email,
      options: { shouldCreateUser: false },
    })
    if (error) setOtpError(t.lock_couldNotSend)
    else setOtpSent(true)
    setOtpSending(false)
  }

  async function verifyOtp() {
    if (otpCode.length !== 8) return
    setOtpVerifying(true)
    setOtpError('')
    const { error } = await supabase.auth.verifyOtp({
      email: user.email,
      token: otpCode,
      type:  'email',
    })
    if (error) {
      setOtpError(t.lock_invalidCode)
      setOtpCode('')
      setOtpVerifying(false)
      codeRef.current?.focus()
      return
    }
    setLocked(false)
    setOtpCode('')
    setOtpSent(false)
    resetTimer()
    setOtpVerifying(false)
  }

  function handleCodeChange(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 8)
    setOtpCode(val)
    setOtpError('')
    if (val.length === 8) {
      // auto-submit when all 6 digits entered
      setTimeout(() => {
        setOtpCode(val)
        document.getElementById('otp-verify-btn')?.click()
      }, 0)
    }
  }

  // Front desk devices let the daily automatic rebook emails happen (the server decides whether anything is due)
  useEffect(() => { if (isFrontDesk(role)) db.rebookTick() }, [role])

  // ── Nav ────────────────────────────────────────────────────────────────────
  // ── New-booking badge ──────────────────────────────────────────────────────
  const [bookingAlerts, setBookingAlerts] = useState(0)
  useEffect(() => {
    let alive = true
    const refresh = () => db.countBookingAlerts().then(n => { if (alive) setBookingAlerts(n) })
    refresh()
    const id = setInterval(refresh, 60000)
    window.addEventListener('booking-alerts-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('booking-alerts-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  // Left sidebar (desktop / iPad) and slide-down menu (phone), in three groups:
  // day-to-day work, business numbers, and the owner's settings.
  const sections = [
    { key: 'daily', title: t.nav_secDaily, items: [
      ...(isFrontDesk(role) ? [{ to: '/today', label: t.nav_today, icon: Home }] : []),
      ...(walkinOn ? [
        { to: '/checkout', label: t.wk_checkout, icon: ShoppingBag, fresh: true },   // every click starts a clear booking
        { to: '/checkout?inprogress=1', label: t.wk_inProgress, icon: Users, inProg: true },   // its own menu item: straight to the In progress screen
      ] : []),
      { to: '/calendar', label: t.nav_calendar, icon: CalendarDays, badge: isFrontDesk(role) ? bookingAlerts : 0 },
      ...(techId && !isOwner ? [{ to: '/my-schedule', label: t.ms_nav, icon: CalendarClock }] : []),
      { to: '/slips/new', label: t.nav_newEntry, icon: Plus },
      { to: '/slips', label: t.nav_transactions, icon: ClipboardList },
      ...(isFrontDesk(role) ? [{ to: '/daily-close', label: t.nav_dailyClose, icon: BookOpen, badge: closeIssues.red.length + closeIssues.large.length, badgeRed: true }] : []),
      ...(isFrontDesk(role) ? [{ to: '/staff-hours', label: t.nav_staffHours, icon: Clock3, warn: !!setupReview.shifts?.length }] : []),
      // Owner: Loyalty is a tab on Clients. Others (no Clients page) keep their Loyalty item.
      ...(isOwner ? [{ to: '/clients', label: t.nav_clients, icon: Users, also: ['/referrals', '/clients/email'] }] : []),
      ...(loyaltyOn && !isOwner && isFrontDesk(role) ? [{ to: '/referrals', label: t.nav_loyalty, icon: Gift }] : []),
      ...(giftOn && isManager ? [{ to: '/gift-cards', label: t.gc_nav, icon: Gift }] : []),
    ] },
    { key: 'business', title: t.nav_secBusiness, items: [
      // Reports, Close history and Slip report share one item (tabs on the page).
      ...(isManager ? [{ to: '/reports', label: t.nav_reports, icon: BarChart2, also: ['/close-history', '/raw-report'] }] : []),
      ...(isOwner ? [{ to: '/payroll', label: t.nav_payroll, icon: DollarSign }] : []),
    ] },
    // Settings, in four small groups (owner only)
    { key: 'set-salon', title: t.nav_secSalon, items: isOwner ? [
      { to: '/admin/settings', label: t.nav_setSalon, icon: Store },
      { to: '/admin/branding', label: t.nav_setBranding, icon: Palette },
      { to: '/admin/techs', label: t.nav_setTechs, icon: UserCog, warn: !!setupReview.techs?.length },
      { to: '/admin/services', label: t.nav_setServices, icon: Scissors, warn: !!setupReview.services?.length },
      { to: '/admin/rotation', label: t.nav_setRotation, icon: ListOrdered },
    ] : [] },
    { key: 'set-selling', title: t.nav_secSelling, items: isOwner ? [
      { to: '/admin/checkout', label: t.ks_nav, icon: ShoppingBag },
      { to: '/admin/loyalty', label: t.nav_setLoyalty, icon: Gift },
    ] : [] },
    { key: 'set-online', title: t.nav_secOnline, items: isOwner ? [
      { to: '/admin/appointments', label: t.nav_setBooking, icon: Globe, warn: !!setupReview.booking?.length },
      { to: '/admin/emails', label: t.nav_setEmails, icon: Mail },
      { to: '/admin/legal', label: t.nav_setLegal, icon: Scale },
    ] : [] },
    { key: 'set-admin', title: t.nav_secAdmin, items: isOwner ? [
      { to: '/admin/logins', label: t.nav_setLogins, icon: ShieldCheck },
      { to: '/activity', label: t.nav_setActivity, icon: History },
    ] : [] },
  ].filter(sec => sec.items.length)

  // Sidebar can shrink to icons only (handy for the calendar on an iPad); remembered per device.
  const onCheckout = location.pathname.startsWith('/checkout')
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('sidebar_collapsed') === '1' } catch { return false } })
  function toggleCollapsed() {
    setCollapsed(c => { const n = !c; try { localStorage.setItem('sidebar_collapsed', n ? '1' : '0') } catch { /* ignore */ } return n })
  }

  // Active when on the item's page or one of the pages it groups (e.g. Reports tabs).
  // '/slips' must not light up on '/slips/new' (that has its own item).
  const navActive = (to, also = []) => [to, ...also].some(p =>
    location.pathname === p ||
    (location.pathname.startsWith(p + '/') && !(p === '/slips' && location.pathname.startsWith('/slips/new'))))

  // New booking and the In progress item share a path; the address' ?inprogress=1 tells them apart.
  const onInProgress = onCheckout && new URLSearchParams(location.search).get('inprogress') === '1'
  const isActive = item => item.inProg ? onInProgress
    : item.to === '/checkout' ? navActive(item.to, item.also) && !onInProgress
    : navActive(item.to, item.also)

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="px-4 h-14 flex items-center justify-between gap-2">
          <Link to="/" className="font-bold text-pink-600 text-lg truncate max-w-[45vw] shrink-0">{salonName || 'Nail POS'}</Link>


          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <div className="hidden md:flex flex-col items-end gap-0.5">
              <span className="text-xs text-gray-400 leading-none">{user?.email}</span>
              <WalkinVersion />
            </div>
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

        {/* Phone menu */}
        {menuOpen && (
          <div className="md:hidden border-t border-gray-200 bg-white px-4 py-3 flex flex-col gap-1 max-h-[calc(100vh-3.5rem)] overflow-y-auto">
            {sections.map(sec => (
              <div key={sec.key} className="mb-1">
                {sec.key === 'set-salon' && isOwner && <div className="pt-2"><SettingsSearch walkinOn={walkinOn} onPicked={() => setMenuOpen(false)} /></div>}
                <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{sec.title}</p>
                {sec.items.map(item => (
                  <NavLink key={item.to} item={item} active={isActive(item)} onClick={() => setMenuOpen(false)} />
                ))}
              </div>
            ))}
            <button
              onClick={handleSignOut}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100 mt-1"
            >
              <LogOut size={16} /> {t.nav_signOut}
            </button>
          </div>
        )}
      </header>

      {/* The sidebar width is shared through --app-sidebar-w so bottom bars (Save bar)
          start where the page content starts instead of sliding under the sidebar. */}
      <div data-app-shell className={`flex flex-1 min-w-0 ${collapsed ? 'md:[--app-sidebar-w:4rem]' : 'md:[--app-sidebar-w:14rem]'}`}>
        <aside className={`hidden md:flex flex-col shrink-0 bg-white border-r border-gray-200 sticky top-14 h-[calc(100vh-3.5rem)] ${collapsed ? 'w-16' : 'w-56'}`}>
          <nav className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-3">
            {sections.map(sec => (
              <div key={sec.key}>
                {sec.key === 'set-salon' && isOwner && !collapsed && <div className="pb-2"><SettingsSearch walkinOn={walkinOn} /></div>}
                {collapsed
                  ? <div className="mx-2 mb-2 border-t border-gray-100" />
                  : <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{sec.title}</p>}
                <div className="flex flex-col gap-0.5">
                  {sec.items.map(item => (
                    <NavLink key={item.to} item={item} active={isActive(item)} compact={collapsed} />
                  ))}
                </div>
              </div>
            ))}
          </nav>
          <button type="button" onClick={toggleCollapsed}
            title={collapsed ? t.nav_expand : t.nav_collapse}
            className="m-2 flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs text-gray-500 hover:bg-gray-100">
            {collapsed ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /> {t.nav_collapse}</>}
          </button>
        </aside>

        <main className="flex-1 min-w-0">
          <div className={`mx-auto ${onCheckout ? '' : 'px-4'} ${onCheckout ? 'max-w-none py-4 px-3' : location.pathname.startsWith('/calendar') ? 'max-w-none py-4' : 'max-w-6xl py-6'}`}>
            {children}
          </div>
        </main>
      </div>
      <Toaster />

      {/* ── Lock screen overlay ──────────────────────────────────────────────── */}
      {locked && (
        <div className="fixed inset-0 z-50 bg-gray-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-8 shadow-2xl">
            <div className="flex flex-col items-center mb-6">
              <div className="w-14 h-14 rounded-full bg-pink-100 flex items-center justify-center mb-4">
                <Lock size={26} className="text-pink-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">{t.lock_sessionLocked}</h2>
              <p className="text-sm text-gray-500 mt-1 text-center">
                {t.lock_inactivity}
              </p>
              <p className="text-xs text-gray-400 mt-2 font-medium">{user?.email}</p>
            </div>

            {!otpSent ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-gray-600 text-center">
                  {t.lock_sendCodeDesc}
                </p>
                <button
                  onClick={sendOtp}
                  disabled={otpSending}
                  className="w-full bg-pink-600 text-white rounded-xl py-3 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {otpSending ? t.lock_sending : t.lock_sendCode}
                </button>
                {otpError && <p className="text-xs text-red-600 text-center">{otpError}</p>}
                <button
                  onClick={handleSignOut}
                  className="w-full text-xs text-gray-400 hover:text-gray-600 py-1"
                >
                  {t.lock_signOutInstead}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-gray-600 text-center">
                  {t.lock_enterCode}
                </p>
                <input
                  ref={codeRef}
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={otpCode}
                  onChange={handleCodeChange}
                  placeholder="00000000"
                  className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-center text-2xl font-bold tracking-widest focus:outline-none focus:border-pink-500"
                />
                {otpError && <p className="text-xs text-red-600 text-center">{otpError}</p>}
                <button
                  id="otp-verify-btn"
                  onClick={verifyOtp}
                  disabled={otpCode.length !== 8 || otpVerifying}
                  className="w-full bg-pink-600 text-white rounded-xl py-3 text-sm font-semibold hover:bg-pink-700 disabled:opacity-50"
                >
                  {otpVerifying ? t.lock_verifying : t.lock_unlock}
                </button>
                <button
                  onClick={() => { setOtpSent(false); setOtpCode(''); setOtpError('') }}
                  className="w-full text-xs text-gray-400 hover:text-gray-600 py-1"
                >
                  {t.lock_resend}
                </button>
                <button
                  onClick={handleSignOut}
                  className="w-full text-xs text-gray-400 hover:text-gray-600 py-1"
                >
                  {t.lock_signOutInstead}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** One menu entry; compact = icon only (collapsed sidebar), with the name as a tooltip. */
function NavLink({ item, active, compact, onClick }) {
  const { to, label, icon: Icon, badge, badgeRed, warn, fresh } = item
  const navigate = useNavigate()
  return (
    <Link
      to={to}
      // "fresh" items (New booking) always arrive with a new timestamp, so even a click while already on the page resets it
      onClick={fresh ? e => { e.preventDefault(); onClick?.(e); navigate(to, { state: { fresh: Date.now() } }) } : onClick}
      title={compact ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-center gap-2.5 rounded-lg text-sm font-medium transition-colors ${
        compact ? 'justify-center px-2 py-2.5' : 'px-3 py-2'
      } ${active ? 'bg-pink-50 text-pink-700' : 'text-gray-600 hover:bg-gray-100'}`}
    >
      <Icon size={17} className="shrink-0" />
      {!compact && <span className="truncate">{label}</span>}
      {!compact && warn && <ReviewMark />}
      {badge > 0 && (
        <span className={`${compact ? 'absolute top-0.5 right-0.5' : 'ml-auto'} min-w-[18px] h-[18px] px-1 rounded-full ${badgeRed ? 'bg-red-600' : 'bg-pink-600'} text-white text-[10px] font-bold flex items-center justify-center`}>{badge}</span>
      )}
      {compact && warn && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-400" />}
    </Link>
  )
}
