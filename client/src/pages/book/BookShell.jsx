import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, UserRound } from 'lucide-react'
import { getSession } from './bookingApi.js'
import { applyBranding } from '../../utils/applyBranding.js'

/**
 * Page frame for the public booking pages (no staff navigation).
 * `brand` (from the booking API's config, utils/branding.mjs) = the salon's
 * colours, font, logo and footer text; undefined while still loading.
 */
export default function BookShell({ salonName, title, onBack, children, footer, brand }) {
  // Browser tab: "Book online · Glamour Nails"
  useEffect(() => {
    document.title = salonName ? `${title} · ${salonName}` : title
  }, [title, salonName])

  // Salon colours + font for the booking pages (remembered on this device for next time)
  const brandKey = brand ? `${brand.color}|${brand.font}` : null
  useEffect(() => {
    if (brandKey === null) return
    const [color, font] = brandKey.split('|')
    applyBranding({ color, font }, 'book')
    return () => applyBranding(null) // leaving the booking pages: back to the default look
  }, [brandKey])

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center gap-2">
          {onBack ? (
            <button type="button" onClick={onBack} className="p-1.5 -ml-1.5 rounded-full hover:bg-gray-100" aria-label="Back">
              <ChevronLeft size={22} />
            </button>
          ) : <span className="w-2" />}
          {brand?.logoUrl && (
            <img src={brand.logoUrl} alt="" className="h-9 max-w-[96px] object-contain shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-pink-600 uppercase tracking-wide truncate">{salonName || ' '}</p>
            <p className="text-base font-bold text-gray-900 truncate -mt-0.5">{title}</p>
          </div>
          <nav className="flex items-center gap-3 shrink-0">
            <Link to="/book/manage" className="text-xs font-medium text-gray-500 hover:text-pink-600 whitespace-nowrap">Manage booking</Link>
            <Link to="/book/account" className="flex items-center gap-1 text-xs font-semibold text-pink-600 hover:text-pink-700 whitespace-nowrap">
              <UserRound size={15} /> {getSession() ? 'My Appointments' : 'Log in'}
            </Link>
          </nav>
        </div>
      </header>
      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-5 pb-32">
        {children}
        {brand?.footer && (
          <p className="mt-10 text-center text-xs text-gray-500 whitespace-pre-line break-words">{brand.footer}</p>
        )}
      </main>
      {footer && (
        <div className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-gray-200">
          <div className="max-w-xl mx-auto px-4 py-3">{footer}</div>
        </div>
      )}
    </div>
  )
}
