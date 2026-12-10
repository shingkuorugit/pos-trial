// Phone numbers: country code + national number. Pure, shared with the booking API.
//
// Stored format (unchanged for North America, so old data and every
// "last 10 digits" comparison keep working):
//   +1  → "1 416-555-0101"
//   any other code → "+44 7911123456"

export const COUNTRY_CODES = [
  { code: '1', label: 'Canada / US' },
  { code: '44', label: 'United Kingdom' },
  { code: '33', label: 'France' },
  { code: '49', label: 'Germany' },
  { code: '39', label: 'Italy' },
  { code: '34', label: 'Spain' },
  { code: '351', label: 'Portugal' },
  { code: '52', label: 'Mexico' },
  { code: '55', label: 'Brazil' },
  { code: '61', label: 'Australia' },
  { code: '64', label: 'New Zealand' },
  { code: '63', label: 'Philippines' },
  { code: '84', label: 'Vietnam' },
  { code: '86', label: 'China' },
  { code: '852', label: 'Hong Kong' },
  { code: '886', label: 'Taiwan' },
  { code: '81', label: 'Japan' },
  { code: '82', label: 'South Korea' },
  { code: '91', label: 'India' },
  { code: '92', label: 'Pakistan' },
  { code: '971', label: 'UAE' },
  { code: '234', label: 'Nigeria' },
  { code: '27', label: 'South Africa' },
]

const KNOWN = COUNTRY_CODES.map(c => c.code).sort((a, b) => b.length - a.length)
// North American area codes never start with 0 or 1, so a leading 1 is always
// the country code someone typed anyway: drop it.
const nanp = d => d.replace(/^1/, '').slice(0, 10)
const digitsOf = s => String(s ?? '').replace(/\D/g, '')

/** "1 416-555-0101" / "4165550101" / "+44 7911123456" → { cc: '1', national: '4165550101' } */
export function splitPhone(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return { cc: '1', national: '' }
  if (raw.startsWith('+')) {
    const spaced = raw.match(/^\+(\d{1,4})[\s-]+(.*)$/)
    if (spaced) return normalize(spaced[1], digitsOf(spaced[2]))
    const d = digitsOf(raw)
    const cc = KNOWN.find(c => d.startsWith(c)) ?? d.slice(0, 1)
    return normalize(cc, d.slice(cc.length))
  }
  // Stored North American format "1 416-555-0101" (also while still being typed).
  if (/^1[\s-]/.test(raw)) return { cc: '1', national: digitsOf(raw.slice(1)).slice(0, 10) }
  const d = digitsOf(raw)
  if (d.length === 11 && d[0] === '1') return { cc: '1', national: d.slice(1) }
  return { cc: '1', national: d.slice(0, 10) }
}

function normalize(cc, national) {
  if (cc === '1') return { cc, national: national.length === 11 && national[0] === '1' ? national.slice(1) : national.slice(0, 10) }
  return { cc, national: national.slice(0, 14) }
}

/** What to show in the number box while typing: "416-555-0101" for +1, plain digits otherwise. */
export function formatNational(cc, national) {
  const d = digitsOf(national)
  if (cc !== '1') return d.slice(0, 14)
  const n = nanp(d)
  let out = n.slice(0, 3)
  if (n.length > 3) out += '-' + n.slice(3, 6)
  if (n.length > 6) out += '-' + n.slice(6)
  return out
}

/** { cc, national } → stored string ('' when no number). */
export function joinPhone(cc, national) {
  const d = digitsOf(national)
  if (!d) return ''
  if (cc === '1') {
    const n = nanp(d)
    let out = '1 ' + n.slice(0, 3)
    if (n.length > 3) out += '-' + n.slice(3, 6)
    if (n.length > 6) out += '-' + n.slice(6)
    return out
  }
  return `+${cc} ${d.slice(0, 14)}`
}

/** A complete number: 10 digits for +1, 6–14 digits for other codes. */
export function phoneComplete(value) {
  const { cc, national } = splitPhone(value)
  return cc === '1' ? national.length === 10 : national.length >= 6 && national.length <= 14
}

/** Clean any accepted input into the stored format, or null if it isn't a full number. */
export function normalizePhone(value) {
  if (!phoneComplete(value)) return null
  const { cc, national } = splitPhone(value)
  return joinPhone(cc, national)
}

/** Display a stored number ("1 416-555-0101", "+44 7911123456"). */
export function displayPhone(value) {
  if (!value) return ''
  const { cc, national } = splitPhone(value)
  return national ? joinPhone(cc, national) : ''
}
