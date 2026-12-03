// Clicking anywhere in a date box opens its calendar, not just the small
// calendar icon. One listener for the whole app (staff + booking pages), so
// every <input type="date"> (and month / week / date-time) gets it for free.
const PICKER_TYPES = new Set(['date', 'month', 'week', 'datetime-local'])

export function openDatePickerOnClick() {
  document.addEventListener('click', e => {
    const el = e.target
    if (!(el instanceof HTMLInputElement) || !PICKER_TYPES.has(el.type)) return
    if (el.disabled || el.readOnly || typeof el.showPicker !== 'function') return
    try { el.showPicker() } catch { /* already open, or the browser refused: the icon still works */ }
  })
}
