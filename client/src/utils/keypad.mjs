// On-screen number pad logic — pure. `value` is the text typed so far.
//   pressKey('', '5') → '5';  pressKey('12', '.') → '12.';  pressKey('12.5', 'back') → '12.'
// Money: at most 2 decimals; PIN: digits only (decimal: false) and maxLen.
export function pressKey(value, key, { decimal = true, maxLen = 8 } = {}) {
  const v = String(value ?? '')
  if (key === 'clear') return ''
  if (key === 'back') return v.slice(0, -1)
  if (key === '.') {
    if (!decimal || v.includes('.') || v.length >= maxLen) return v
    return v === '' ? '0.' : v + '.'
  }
  if (!/^[0-9]$/.test(key)) return v
  if (v.length >= maxLen) return v
  if (v.includes('.') && v.split('.')[1].length >= 2) return v
  if (v === '0') return key
  return v + key
}

/**
 * Which on-screen key a physical keyboard key stands for (top-row digits and the
 * numpad both arrive as '0'–'9'): digits, '.' (also ',') when decimals are allowed,
 * Backspace → 'back', Delete → 'clear'. Anything else → null.
 */
export function padKeyFor(key, { decimal = true } = {}) {
  if (/^[0-9]$/.test(key)) return key
  if ((key === '.' || key === ',') && decimal) return '.'
  if (key === 'Backspace') return 'back'
  if (key === 'Delete') return 'clear'
  return null
}
