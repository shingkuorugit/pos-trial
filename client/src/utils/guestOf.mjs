// "Guest of <booker>": the visit belongs to the client who made the booking, but the person coming in is someone else.
// The appointment's own name is the guest's; the client record is the booker's. Names are compared by first + last word.
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean)
const key = s => { const w = norm(s); return w.length ? `${w[0]} ${w.length > 1 ? w[w.length - 1] : ''}`.trim() : '' }

/** The booker's name when the appointment's name is a different person, else ''. */
export function guestOfName(apptName, clientName) {
  const a = key(apptName), c = key(clientName)
  if (!a || !c || a === c) return ''
  if (/^(no name|walk in|walkin)$/.test(norm(apptName).join(' '))) return ''
  return String(clientName).trim()
}
