import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, UserRound } from 'lucide-react'
import { getSession, SESSION_EVENT } from './bookingApi.js'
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
export default function BookShell({ salonName, title, onBack, children, footer, brand: liveBrand, gtmId }) {
  const [saved] = useState(() => cachedBrand('book'))
  const [signedIn, setSignedIn] = useState(() => !!getSession())
  useEffect(() => {
    const sync = () => setSignedIn(!!getSession())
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
          {brand?.logoUrl && (
            <img src={brand.logoUrl} alt={bigLogo ? salonName || '' : ''} className={`object-contain shrink-0 ${bigLogo ? 'h-11 max-w-[170px]' : 'h-9 max-w-[96px]'}`} />
          )}
          <div className="min-w-0 flex-1">
            {/* A big logo already shows the salon's name */}
            {!bigLogo && <p className="text-[11px] font-semibold text-pink-600 uppercase tracking-wide truncate">{salonName || ' '}</p>}
            <p className={`book-heading font-bold text-gray-900 truncate ${bigLogo ? 'text-sm' : 'text-base -mt-0.5'}`}>{title}</p>
          </div>
          <nav className="flex items-center gap-3 shrink-0">
            <Link to="/book/manage" className="text-xs font-medium text-gray-500 hover:text-pink-600 whitespace-nowrap">Manage booking</Link>
            <Link to="/book/account" className="flex items-center gap-1 text-xs font-semibold text-pink-600 hover:text-pink-700 whitespace-nowrap">
              <UserRound size={15} /> {signedIn ? 'My Appointments' : 'Log in'}
            </Link>
          </nav>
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
      {footer && (
        <div className="book-header fixed bottom-0 inset-x-0 z-20 bg-white border-t border-gray-200">
          <div className="max-w-xl mx-auto px-4 py-3">{footer}</div>
        </div>
      )}
    </div>
  )
}
