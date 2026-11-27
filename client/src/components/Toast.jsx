import { useEffect, useState } from 'react'
import { Check, AlertCircle } from 'lucide-react'

// Tiny app-wide toast: call toast('Saved') after anything that saves instantly
// (switches, uploads, pop-ups) so the owner always sees it worked. <Toaster />
// is mounted once in Layout. Pages with a Save bar already show their own status.

const EVENT = 'app-toast'
let nextId = 1

/** Show a short message at the bottom of the screen. kind: 'ok' (default) | 'error'. */
export function toast(message, kind = 'ok') {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { id: nextId++, message, kind } }))
}

export function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const timers = new Set()
    const onToast = e => {
      const item = e.detail
      setItems(list => [...list.slice(-2), item]) // at most 3 at once
      const id = setTimeout(() => { setItems(list => list.filter(x => x.id !== item.id)); timers.delete(id) }, item.kind === 'error' ? 5000 : 2200)
      timers.add(id)
    }
    window.addEventListener(EVENT, onToast)
    return () => { window.removeEventListener(EVENT, onToast); timers.forEach(clearTimeout) }
  }, [])
  if (!items.length) return null
  return (
    // Sits above the floating Save bar (bottom-20) so the two never overlap.
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-sm" aria-live="polite">
      {items.map(x => (
        <div key={x.id}
          className={`pointer-events-auto flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium shadow-lg ${
            x.kind === 'error' ? 'bg-red-600 text-white' : 'bg-gray-900 text-white'
          }`}>
          {x.kind === 'error' ? <AlertCircle size={15} /> : <Check size={15} className="text-green-400" />}
          <span>{x.message}</span>
        </div>
      ))}
    </div>
  )
}
