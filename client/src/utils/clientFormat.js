// Small formatters shared by the Clients page and the client profile window.

export function formatClientId(num) {
  if (!num) return '—'
  return String(num).padStart(9, '0').replace(/(\d{3})(\d{3})(\d{3})/, '$1,$2,$3')
}

export function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
}
