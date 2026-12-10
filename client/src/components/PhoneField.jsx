import { useState } from 'react'
import { COUNTRY_CODES, splitPhone, formatNational, joinPhone } from '../utils/phone.mjs'

/**
 * Phone number with a country-code dropdown (default +1), so people type a
 * normal 10-digit number without the leading 1.
 * value / onChange use the stored format ("1 416-555-0101", "+44 7911123456").
 * `className` styles the outer box (use the page's usual input class).
 */
export default function PhoneField({ value, onChange, className = '', placeholder, required, disabled, autoComplete = 'tel', id, autoFocus }) {
  const parsed = splitPhone(value)
  // Keep the chosen code even while the number box is still empty.
  const [ccState, setCc] = useState(parsed.cc)
  const cc = value ? parsed.cc : ccState
  const national = formatNational(cc, parsed.national)

  return (
    <div className={`flex items-stretch p-0! overflow-hidden focus-within:ring-2 focus-within:ring-pink-500 ${className} ${disabled ? 'opacity-60' : ''}`}>
      <select
        aria-label="Country code"
        value={cc}
        disabled={disabled}
        onChange={e => { setCc(e.target.value); onChange(joinPhone(e.target.value, parsed.national)) }}
        className="shrink-0 bg-gray-50 border-r border-gray-200 pl-2 pr-1 text-sm text-gray-700 focus:outline-none"
      >
        {COUNTRY_CODES.map(c => <option key={c.code} value={c.code} title={c.label}>+{c.code}</option>)}
      </select>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete={autoComplete === 'tel' ? 'tel-national' : autoComplete}
        autoFocus={autoFocus}
        required={required}
        disabled={disabled}
        placeholder={placeholder ?? (cc === '1' ? '416-555-0101' : 'Phone number')}
        value={national}
        onChange={e => onChange(joinPhone(cc, e.target.value))}
        className="flex-1 min-w-0 bg-transparent px-3 py-2.5 focus:outline-none"
      />
    </div>
  )
}
