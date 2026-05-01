import { useState, useRef, useEffect } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * Drop-in replacement for <select> that lets the user type to filter options.
 *
 * Props:
 *   value       – currently selected option id ('' = nothing selected)
 *   onChange    – called with the new id string
 *   options     – [{ id, label }]
 *   placeholder – shown when nothing is selected
 *   className   – forwarded to the outer wrapper div
 */
export default function SearchableSelect({ value, onChange, options = [], placeholder = 'Select…', className = '' }) {
  const [query, setQuery] = useState('')
  const [open,  setOpen]  = useState(false)
  const wrapRef  = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    function onDown(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  const selected = options.find(o => String(o.id) === String(value))

  const filtered = query.trim()
    ? options.filter(o => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options

  function handleSelect(id) {
    onChange(id)
    setQuery('')
    setOpen(false)
  }

  function handleFocus() {
    setQuery('')
    setOpen(true)
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      setOpen(false)
      setQuery('')
      inputRef.current?.blur()
    }
    if (e.key === 'Enter' && filtered.length > 0) {
      handleSelect(filtered[0].id)
    }
  }

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          value={open ? query : (selected?.label ?? '')}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onFocus={handleFocus}
          onClick={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full border border-gray-300 rounded-lg px-2 py-2 pr-7 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500"
        />
        <ChevronDown size={13} className="absolute right-2 text-gray-400 pointer-events-none shrink-0" />
      </div>

      {open && (
        <div className="absolute z-50 top-full left-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-96 overflow-y-auto w-full min-w-[180px]">
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-sm text-gray-400 italic">No matches</p>
          ) : (
            filtered.map(opt => (
              <button
                key={opt.id}
                type="button"
                onMouseDown={e => { e.preventDefault(); handleSelect(opt.id) }}
                className={`w-full text-left px-3 py-2 text-sm truncate
                  ${String(opt.id) === String(value)
                    ? 'bg-pink-50 text-pink-700 font-medium'
                    : 'text-gray-700 hover:bg-pink-50 hover:text-pink-700'}`}
              >
                {opt.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
