import { useEffect, useRef } from 'react'
import { Delete } from 'lucide-react'
import { padKeyFor } from '../../utils/keypad.mjs'
import { stepSizes } from '../../utils/viewSize.mjs'

/**
 * Big on-screen number pad. onKey gets '0'-'9', '.', 'back' or 'clear'.
 * The physical keyboard works too (number row and numpad; Backspace, Delete,
 * and Enter when onEnter is given) unless a text box has the focus.
 */
export default function NumberPad({ onKey, decimal = true, onEnter, className = '', view = 'medium', fill = false }) {
  const z = stepSizes(view)
  // Keep the latest callbacks in a ref so the keyboard listener is added once, not on every key press.
  const cb = useRef({ onKey, onEnter })
  useEffect(() => { cb.current = { onKey, onEnter } })
  useEffect(() => {
    function onKeyDown(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const k = padKeyFor(e.key, { decimal })
      if (k) { e.preventDefault(); cb.current.onKey(k); return }
      if (e.key === 'Enter' && cb.current.onEnter) { e.preventDefault(); cb.current.onEnter() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [decimal])

  const key = (k, label, extra = '') => (
    <button
      key={k} type="button" onClick={() => onKey(k)} aria-label={typeof label === 'string' ? label : k}
      onMouseDown={e => e.preventDefault()} /* keep focus off the key so Enter never re-presses it */
      className={`${z.pad} ${fill ? 'lg:min-h-9! lg:h-full' : ''} rounded-2xl border-2 border-gray-200 bg-white font-bold text-gray-800 select-none hover:bg-pink-100 active:bg-pink-100 ${extra}`}
    >
      {label}
    </button>
  )
  return (
    <div className={`grid grid-cols-3 gap-2 ${fill ? 'lg:flex-1 lg:min-h-0 lg:max-h-[32rem] lg:grid-rows-4' : ''} ${className}`}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => key(d, d))}
      {decimal ? key('.', '.') : key('clear', 'C', 'text-red-600')}
      {key('0', '0')}
      {key('back', <Delete size={26} className="mx-auto" />, 'text-gray-600')}
    </div>
  )
}
