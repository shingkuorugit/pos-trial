import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { bookingApi } from './bookingApi.js'
import { GoogleButton } from './AccountForms.jsx'
import { phoneOrEmailCase } from '../../utils/textCase.mjs'

const INPUT = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-500'

/**
 * "Manage booking" pop-up for signed-out visitors (opened from the booking header): sign in with Google or
 * email, or find one booking with its booking ID + the phone or email it was booked with. The lookup itself
 * happens on /book/manage (the contact travels in router state, never in the address bar).
 * `googleEnabled` may be passed by a page that already has the config; otherwise it is asked for once.
 */
export default function ManageSheet({ open, onClose, googleEnabled }) {
  const navigate = useNavigate()
  const [fetched, setFetched] = useState(null) // only used when the page didn't pass googleEnabled
  const google = googleEnabled ?? fetched
  const [code, setCode] = useState('')
  const [contact, setContact] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || google !== null) return
    bookingApi('config').then(c => setFetched(!!c?.googleEnabled)).catch(() => setFetched(false))
  }, [open, google])
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  function find(e) {
    e.preventDefault()
    if (code.length !== 8) return setError('A booking ID has 8 letters and numbers, e.g. K7QM4XPA.')
    if (!contact.trim()) return setError('Enter the phone number or email you booked with.')
    setError('')
    onClose()
    navigate(`/book/manage?code=${code}`, { state: { contact: contact.trim() } })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Manage booking">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl px-5 pt-3 pb-6 max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-gray-300 sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between mb-3">
          <h2 className="book-heading text-2xl font-semibold text-gray-900">Manage booking</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded-full hover:bg-gray-100 text-gray-600"><X size={20} /></button>
        </div>

        <p className="font-semibold text-gray-900">Sign in</p>
        <p className="text-sm text-gray-500 mb-3">See all your bookings and loyalty points.</p>
        <div className="flex flex-col gap-2">
          {google && <GoogleButton />}
          <Link to="/book/account" onClick={onClose}
            className="w-full border border-gray-300 bg-white rounded-xl py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 text-center">
            Continue with email
          </Link>
        </div>

        <div className="flex items-center gap-3 my-5 text-[11px] font-semibold tracking-widest text-gray-400">
          <span className="flex-1 h-px bg-gray-200" />NO ACCOUNT?<span className="flex-1 h-px bg-gray-200" />
        </div>

        <form onSubmit={find} className="flex flex-col gap-3">
          <p className="font-semibold text-gray-900">Find your booking</p>
          <label className="block">
            <span className="block text-xs font-semibold text-gray-700 mb-1">Booking ID</span>
            <input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} placeholder="e.g. K7QM4XPA"
              value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
              className={`${INPUT} font-mono tracking-[0.2em] uppercase`} />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-gray-700 mb-1">Phone or email you booked with</span>
            <input autoComplete="off" value={contact} onChange={e => setContact(phoneOrEmailCase(e.target.value))} className={INPUT} />
          </label>
          {error && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
          <button type="submit" className="w-full bg-pink-600 text-white rounded-xl py-3 font-semibold hover:bg-pink-700 flex items-center justify-center gap-2">
            <Search size={18} /> Find booking
          </button>
          <p className="text-xs text-gray-500 text-center">Your booking ID is in your confirmation email or text.</p>
        </form>
      </div>
    </div>
  )
}
