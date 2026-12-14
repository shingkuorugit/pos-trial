// The checkout cart — pure. A cart is { lines, discount, client }:
//   lines     one service by one tech each: { id, techId, serviceId, price, parentId }.
//             A main has parentId null; its add-ons point at it (parentId = main line id),
//             so removing a main takes its add-ons with it. One customer may have several techs.
//   discount  null | { mode: 'fixed'|'percent', value, reason }  (needs the access code)
//   client    null | { id, name }  (optional "Add phone number"; null = Walk-in)
//   customerName  '' | a name typed without a phone (saved on the slip / appointment; no client record)
//   appointmentId  null | uuid  (the started/booked appointment this cart pays for; completed on save)

let seq = 0
const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`
const r2 = n => Math.round((Number(n) || 0) * 100) / 100

export const emptyCart = () => ({ lines: [], discount: null, client: null, customerName: '', appointmentId: null })

/**
 * Add a main + its add-ons for one tech. `main`/`addons` = { service, price }.
 * requested: the client asked for this tech (Staff recommendation: costs half the minutes).
 */
// any = picked "Any professional" on the tech list: the tech on the line is only a stand-in (Book a time lets the engine choose)
export function addGroup(cart, techId, main, addons = [], requested = false, any = false) {
  const flags = { ...(requested ? { requested: true } : {}), ...(any ? { any: true } : {}) }
  const mainLine = { id: newId(), techId, serviceId: main.service.id, price: r2(main.price), parentId: null, ...flags }
  const kids = addons.map(a => ({ id: newId(), techId, serviceId: a.service.id, price: r2(a.price), parentId: mainLine.id, ...flags }))
  return { ...cart, lines: [...cart.lines, mainLine, ...kids] }
}

export function removeGroup(cart, mainLineId) {
  const lines = cart.lines.filter(l => l.id !== mainLineId && l.parentId !== mainLineId)
  return { ...cart, lines, ...(lines.length ? {} : { discount: null }) }
}

/** Change one line's price (access code already checked by the caller). */
export function setLinePrice(cart, lineId, price) {
  return { ...cart, lines: cart.lines.map(l => (l.id === lineId ? { ...l, price: r2(Math.max(0, price)) } : l)) }
}

export function setDiscount(cart, discount) {
  const ok = discount && Number(discount.value) > 0 && ['fixed', 'percent'].includes(discount.mode)
  return { ...cart, discount: ok ? { mode: discount.mode, value: r2(discount.value), reason: discount.reason || null } : null }
}

export function setClient(cart, client) {
  // created: the client was made at THIS checkout (Add phone number), so staff may still change it until the sale is closed;
  // everyone else is already in the client list and is shown read-only.
  return { ...cart, client: client?.id ? { id: client.id, name: client.name ?? '', ...(client.created ? { created: true, phone: String(client.phone ?? '') } : {}) } : null }
}

/** Just a name for the customer (no phone, no client record). */
export function setCustomerName(cart, name) {
  return { ...cart, customerName: String(name ?? '').trim().slice(0, 60) }
}

/** The name to show / save: the client's, else the typed one, else ''. */
export function nameOf(cart) {
  return cart.client?.name || cart.customerName || ''
}

/** [{ main, addons }] in the order they were added. */
export function groupsOf(cart) {
  return cart.lines.filter(l => !l.parentId)
    .map(main => ({ main, addons: cart.lines.filter(l => l.parentId === main.id) }))
}

export function subtotalOf(cart) {
  return r2(cart.lines.reduce((s, l) => s + (Number(l.price) || 0), 0))
}

/** Online promo on the sale (from the booking, or picked by the front desk): a fixed $ snapshot. stack = loyalty credits allowed too. */
export function setPromo(cart, promo) {
  return { ...cart, promo: promo && Number(promo.amount) > 0 ? { name: String(promo.name || 'Promo'), amount: r2(promo.amount), stack: promo.stack === true, ...(promo.codeId ? { codeId: promo.codeId } : {}) } : null }
}
export function promoOf(cart) {
  return cart.promo ? Math.min(r2(cart.promo.amount), subtotalOf(cart)) : 0
}
/** Why the sale is discounted ("Online promo: Holiday 20%", plus the staff reason if both). */
export function discountReasonOf(cart) {
  return [cart.promo ? `Online promo: ${cart.promo.name}` : null, cart.discount?.reason].filter(Boolean).join(' · ') || null
}

/** Discount in dollars (staff discount + online promo), never more than the subtotal. */
export function discountOf(cart) {
  const sub = subtotalOf(cart)
  const d = cart.discount
  const manual = !d ? 0 : Math.min(d.mode === 'percent' ? r2(sub * Math.min(100, d.value) / 100) : r2(d.value), sub)
  return Math.min(r2(manual + promoOf(cart)), sub)
}

/** Defensive load of a cart saved in sessionStorage. */
export function sanitizeCart(raw) {
  const lines = Array.isArray(raw?.lines) ? raw.lines : []
  const cart = setClient(setDiscount({
    lines: lines.filter(l => l && typeof l.id === 'string' && l.techId && l.serviceId)
      .map(l => ({ id: l.id, techId: l.techId, serviceId: l.serviceId, price: r2(l.price), parentId: l.parentId ?? null, ...(l.requested === true ? { requested: true } : {}), ...(l.any === true ? { any: true } : {}) })),
  }, raw?.discount), raw?.client)
  return { ...(raw?.promo && Number(raw.promo.amount) > 0 ? setPromo(cart, raw.promo) : cart), customerName: typeof raw?.customerName === 'string' ? raw.customerName.trim().slice(0, 60) : '', appointmentId: typeof raw?.appointmentId === 'string' && cart.lines.length ? raw.appointmentId : null,
    // picked from the In progress list (not the calendar): no "From the calendar" bar
    ...(raw?.inProgress === true && typeof raw?.appointmentId === 'string' && cart.lines.length ? { inProgress: true } : {}) }
}
