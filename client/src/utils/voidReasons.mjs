// Voiding at the walk-in checkout — pure helpers shared by the kiosk and tests.
// Reasons are stored in English (the owner reads them in the activity log) while
// the tiles show the device language (strings wk_reason_<key>).

export const VOID_REASONS = [
  { key: 'left', text: 'Customer left' },
  { key: 'wrong', text: 'Wrong service' },
  { key: 'mistake', text: 'Entered by mistake' },
  { key: 'other', text: 'Other' },
]

/** "Undo last sale" is free (no void code) only for the first minute after the sale. */
export const FREE_UNDO_MS = 60 * 1000

export function undoNeedsCode(saleAtMs, nowMs) {
  return nowMs - saleAtMs > FREE_UNDO_MS
}

export function reasonText(key) {
  return VOID_REASONS.find(r => r.key === key)?.text ?? 'Other'
}
