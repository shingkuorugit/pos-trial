import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CalendarDays, Check, ChevronLeft, UserRound } from 'lucide-react'
import { getSession, loadInitials, SESSION_EVENT } from './bookingApi.js'
import ManageSheet from './ManageSheet.jsx'
import { applyBranding, cachedBrand } from '../../utils/applyBranding.js'
import { bookThemeProps } from '../../utils/branding.mjs'
import { BookGlow, BookTopBar } from './BookTheme.jsx'
import { loadGtm } from './gtm.js'

/**
 * Page frame for the public booking pages (no staff navigation).
 * `brand` (from the booking API's config, utils/branding.mjs) = the salon's
 * colours, font, logo, footer text and booking page style; undefined while
 * still loading (the last one this device saw is used meanwhile).
 */
export default function BookShell({ salonName, title, onBack, children, footer, brand: liveBrand, gtmId, googleEnabled }) {
  const [saved] = useState(() => cachedBrand('book'))
  const [sheet, setSheet] = useState(false)
  // The account and Manage booking pages are the places the pop-up leads to: no button there.
  const { pathname } = useLocation()
  const onManagePage = pathname === '/book/account' || pathname === '/book/manage'
  const [signedIn, setSignedIn] = useState(() => !!getSession())
  const [initials, setInitials] = useState(() => loadInitials())
  useEffect(() => {
    const sync = () => { setSignedIn(!!getSession()); setInitials(loadInitials()) }
    window.addEventListener(SESSION_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => { window.removeEventListener(SESSION_EVENT, sync); window.removeEventListener('storage', sync) }
  }, [])
  const brand = liveBrand ?? saved

  // Browser tab: "Book online · Glamour Nails"
  useEffect(() => {
    document.title = salonName ? `${title} · ${salonName}` : title
  }, [title, salonName])

  // Google Tag Manager, if the salon set one up (booking pages only)
  useEffect(() => { if (gtmId) loadGtm(gtmId) }, [gtmId])

  // Salon colours + fonts for the booking pages (remembered on this device for next time)
  const brandJson = liveBrand ? JSON.stringify(liveBrand) : null
  useEffect(() => {
    if (brandJson === null) return
    applyBranding(JSON.parse(brandJson), 'book')
    return () => applyBranding(null) // leaving the booking pages: back to the default look
  }, [brandJson])

  const theme = bookThemeProps(brand)
  const bigLogo = brand?.logoBig && brand?.logoUrl

  return (
    <div {...theme} style={{ ...theme.style, '--book-header-h': bigLogo ? '4rem' : '3.5rem' }} className={`${theme.className} relative min-h-screen flex flex-col`}>
      <BookGlow colors={brand?.glow} fixed />
      <BookTopBar text={brand?.topbar} />
      <header className="book-header bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className={`max-w-xl mx-auto px-4 flex items-center gap-2 ${bigLogo ? 'h-16' : 'h-14'}`}>
          {onBack ? (
            <button type="button" onClick={onBack} className="p-1.5 -ml-1.5 rounded-full hover:bg-gray-100" aria-label="Back">
              <ChevronLeft size={22} />
            </button>
          ) : <span className="w-2" />}
          {/* Top-left: only the salon's logo (fitted to the corner), or nothing. The page itself says where you are. */}
          <div className="min-w-0 flex-1 flex items-center">
            {brand?.logoUrl && (
              <Link to="/book" className="block min-w-0" aria-label={salonName ? `${salonName} – book online` : 'Book online'}>
                <img src={brand.logoUrl} alt={salonName || ''} className={`block object-contain object-left w-auto max-w-full ${bigLogo ? 'h-12' : 'h-10'}`} />
              </Link>
            )}
          </div>
          {signedIn ? (
            // Signed in: a round account button with the client's initials (back to My Appointments).
            // Until account-me has answered once on this device, a person icon stands in.
            <Link to="/book/account" aria-label="My account" title="My account"
              className="relative shrink-0 w-10 h-10 rounded-full bg-pink-700 text-white flex items-center justify-center hover:bg-pink-800">
              {initials ? <span className="text-sm font-semibold tracking-wide" aria-hidden="true">{initials}</span> : <UserRound size={20} />}
              <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-green-500 border-2 border-white flex items-center justify-center" aria-hidden="true">
                <Check size={9} strokeWidth={4} className="text-white" />
              </span>
            </Link>
          ) : !onManagePage && (
            // Signed out: one button. It opens the sign-in / find-your-booking pop-up.
            <button type="button" onClick={() => setSheet(true)}
              className="shrink-0 flex items-center gap-1.5 rounded-full bg-pink-50 text-pink-700 hover:bg-pink-100 px-3.5 h-10 text-xs font-semibold whitespace-nowrap">
              <CalendarDays size={15} /> Manage booking
            </button>
          )}
        </div>
      </header>
      {/* relative (no z-index): paints above the glow, but pop-ups inside (add-on window) still sit above the header/footer bars */}
      <main className="relative flex-1 w-full max-w-xl mx-auto px-4 py-5 pb-32">
        {children}
        {brand?.footer && (
          <p className="mt-10 text-center text-xs text-gray-500 whitespace-pre-line break-words">{brand.footer}</p>
        )}
        {/* Privacy Policy + Terms (utils/legal.mjs) on every booking page */}
        <p className={`${brand?.footer ? 'mt-3' : 'mt-10'} text-center text-xs text-gray-400`}>
          <Link to="/book/privacy" className="hover:text-pink-600 hover:underline">Privacy Policy</Link>
          <span className="mx-2" aria-hidden="true">·</span>
          <Link to="/book/terms" className="hover:text-pink-600 hover:underline">Terms of Service</Link>
        </p>
      </main>
      {!signedIn && <ManageSheet open={sheet} onClose={() => setSheet(false)} googleEnabled={googleEnabled} />}
      {footer && (
        <div className="book-header fixed bottom-0 inset-x-0 z-20 bg-white border-t border-gray-200">
          <div className="max-w-xl mx-auto px-4 py-3">{footer}</div>
        </div>
      )}
    </div>
  )
}
