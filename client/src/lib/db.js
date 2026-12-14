import { supabase } from './supabase.js'
import { torontoToday } from '../utils/calculations.js'
import { addDays, salonToUtc, utcToSalon } from '../utils/schedule.mjs'
import { findHoursProblems, newlyAffected } from '../utils/hoursProblems.mjs'
import { isAddonCategory } from '../utils/serviceOrder.mjs'
import { DUE_STATUSES, SOON_MIN, PREVIOUS_DAYS, inProgressList } from '../utils/inProgress.mjs'
import { resizeImageForUpload } from '../utils/imageResize.mjs'
import { ROTATION_KEYS, effectiveSuggestMode } from '../utils/waitTime.mjs'
import { buildFairDay } from '../utils/fairDay.js'
import { planMoves } from '../utils/flexMove.mjs'
import { planSplit, unitsOf } from '../utils/splitServices.mjs'
import { buildAddonResolver } from '../utils/addons.mjs'
import { reviewBlocked } from '../utils/reviews.mjs'

// ── Normalization ─────────────────────────────────────────────────────────────
// Supabase returns snake_case. Pages use camelCase for nested objects.
// These helpers add camelCase aliases so existing page code works unchanged.

function normalizeLine(li) {
  if (!li) return li
  return {
    ...li,
    techId:           li.tech_id,
    techName:         li.tech_name,
    techCommissionPct: li.tech_commission_pct,
    techRequested:    li.tech_requested ?? false,
    serviceId:        li.service_id,
    serviceName:      li.service_name,
    serviceCategory:  li.service_category,
  }
}

function normalizeTip(t) {
  if (!t) return t
  return { ...t, techId: t.tech_id, techName: t.tech_name }
}

function normalizeSlip(slip) {
  if (!slip) return null
  return {
    ...slip,
    clientId:        slip.client_id,
    clientName:      slip.client_name,
    line_items:      (slip.line_items      ?? []).map(normalizeLine),
    tips:            (slip.tips            ?? []).map(normalizeTip),
    gift_card_sales: slip.gift_card_sales  ?? [],
  }
}

function normalizePayrollLine(li) {
  if (!li) return li
  return { ...li, techId: li.tech_id, techName: li.tech_name }
}

function normalizePayrollRun(run) {
  if (!run) return null
  return { ...run, line_items: (run.line_items ?? []).map(normalizePayrollLine) }
}

// ── Slip SELECT fragment ───────────────────────────────────────────────────────
const SLIP_SELECT = `*, line_items:slip_line_items(*), tips:slip_tips(*), gift_card_sales:slip_gift_card_sales(*)`

// ── Appointment helpers ───────────────────────────────────────────────────────
const APPT_SELECT = '*, items:appointment_items(*)'

// Bell/badge: waiting for approval, new or changed online bookings, and
// cancellations made by the client — until a staff member opens them.
// Client change requests (migration 030) stay until marked handled.
const ALERT_FILTER =
  'status.eq.pending,' +
  'and(source.eq.online,seen_by_staff.eq.false,status.neq.cancelled),' +
  'and(cancelled_by_customer.eq.true,seen_by_staff.eq.false),' +
  'and(change_request.not.is.null,change_request_handled_at.is.null,status.in.(pending,booked))'

/** Does this appointment have a client change request nobody has handled yet? */
export function hasOpenChangeRequest(appt) {
  return !!appt?.change_request && !appt.change_request_handled_at && ['pending', 'booked'].includes(appt.status)
}

function sortApptItems(appt) {
  return {
    ...appt,
    items: [...(appt.items ?? [])].sort((a, b) =>
      a.guest_index - b.guest_index || a.start_at.localeCompare(b.start_at) || a.sort_order - b.sort_order),
  }
}

// ── Waitlist (migration 071, api/_lib/waitlist.mjs) ──
// When staff cancel or move a booking its old time is open again: ask the server to email "Take this time" to the waitlist.
// Nothing is sent unless the owner turned the waitlist on; failures never get in the way of the calendar action.
let waitlistOnCache = null
async function waitlistIsOn() {
  if (waitlistOnCache == null) {
    const { data } = await supabase.from('app_settings').select('value').eq('key', 'waitlist_enabled').maybeSingle()
    waitlistOnCache = data?.value === 'true'
  }
  return waitlistOnCache
}
async function waitlistPost(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ action, ...payload }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong.')
  return data
}
async function apptSalonDate(appointmentId) {
  const { data } = await supabase.from('appointment_items').select('start_at').eq('appointment_id', appointmentId).order('start_at').limit(1)
  return data?.[0]?.start_at ? utcToSalon(data[0].start_at).date : null
}
function kickWaitlist(dates) {
  const clean = [...new Set((dates ?? []).filter(Boolean))]
  if (!clean.length) return
  waitlistIsOn().then(on => (on ? waitlistPost('waitlist-kick', { dates: clean }) : null)).catch(() => {})
}
// Offers nobody answered in time are passed on to the next people; asked at most every 5 minutes per browser (staff calendar)
function recheckWaitlist() {
  try {
    const last = Number(sessionStorage.getItem('waitlist_recheck') || 0)
    if (Date.now() - last < 5 * 60000) return
    sessionStorage.setItem('waitlist_recheck', String(Date.now()))
  } catch { /* storage blocked: just go on */ }
  waitlistIsOn().then(on => (on ? waitlistPost('waitlist-recheck') : null)).catch(() => {})
}

function overlapError() {
  const err = new Error('That time overlaps another booking for the same tech.')
  err.code = 'OVERLAP'
  return err
}

function itemRows(appointmentId, items, allowOverlap) {
  return items.map((it, i) => ({
    appointment_id:     appointmentId,
    guest_index:        it.guest_index ?? 0,
    guest_name:         it.guest_name || null,
    service_id:         it.service_id || null,
    service_name:       it.service_name,
    tech_id:            it.tech_id,
    tech_requested:     it.tech_requested ?? false,
    start_at:           it.start_at,
    end_at:             it.end_at,
    price:              it.price ?? 0,
    sort_order:         i,
    active:             true,
    enforce_no_overlap: allowOverlap ? false : (it.enforce_no_overlap ?? true),
    // "Any professional" (migration 058): the engine may move this booking to another free tech until the visit starts
    ...(it.flexible ? { flexible: true } : {}),
  }))
}

/**
 * A staff booking for a specific tech collides with a flexible "any professional" booking (migration 058, owner
 * switch flexible_any): move that one to another free tech first (utils/flexMove.mjs). True if anything was moved.
 */
async function makeRoomForItems(items) {
  try {
    const dates = [...new Set(items.filter(i => i.tech_id).map(i => utcToSalon(i.start_at).date))]
    const [techs, techServices] = await Promise.all([db.getTechs(), db.getTechServices()])
    const active = techs.filter(t => t.is_active)
    let moved = false
    for (const date of dates) {
      const dayLoad = { date, ...(await db.getDayLoad(date)) }
      if (!dayLoad.flexAny) return false
      const day = buildFairDay({ dayLoad, date, techs: active, techServices, cleanup: dayLoad.cleanup })
      if (!day) return false
      const placements = items.filter(i => i.tech_id && utcToSalon(i.start_at).date === date)
        .map(i => ({ techId: i.tech_id, start: utcToSalon(i.start_at).minutes, end: utcToSalon(i.end_at).minutes, gi: i.guest_index ?? 0 }))
      const moves = planMoves(day, placements)
      if (!moves) return false
      for (const m of moves) {
        const { error } = await supabase.from('appointment_items').update({ tech_id: m.to }).in('id', m.itemIds)
        if (error) return false
        moved = true
      }
    }
    return moved
  } catch {
    return false
  }
}

async function insertApptItems(appointmentId, items, allowOverlap) {
  const rows = itemRows(appointmentId, items, allowOverlap)
  let { error } = await supabase.from('appointment_items').insert(rows)
  if (error?.code === '23P01' && !allowOverlap && await makeRoomForItems(items)) {
    ({ error } = await supabase.from('appointment_items').insert(rows))
  }
  if (error) {
    if (error.code === '23P01') throw overlapError()
    throw new Error(error.message)
  }
}

/**
 * Swap an appointment's items for a new set without ever losing the old ones:
 * old items are switched off (freeing their time) → new ones inserted →
 * old ones deleted. If the insert fails, the old items are switched back on.
 */
async function replaceApptItems(appointmentId, items, allowOverlap) {
  const { data: old, error: readErr } = await supabase
    .from('appointment_items').select('id, active').eq('appointment_id', appointmentId)
  if (readErr) throw new Error(readErr.message)
  const oldIds = (old ?? []).map(r => r.id)
  const wasActive = (old ?? []).some(r => r.active)

  if (oldIds.length) {
    const { error } = await supabase.from('appointment_items').update({ active: false }).in('id', oldIds)
    if (error) throw new Error(error.message)
  }
  try {
    await insertApptItems(appointmentId, items, allowOverlap)
  } catch (err) {
    if (oldIds.length && wasActive) {
      await supabase.from('appointment_items').update({ active: true }).in('id', oldIds)
    }
    throw err
  }
  if (oldIds.length) await supabase.from('appointment_items').delete().in('id', oldIds)
}

// ── Public API ────────────────────────────────────────────────────────────────
export const db = {

  // ── Techs ──────────────────────────────────────────────────────────────────
  async getTechs() {
    const { data } = await supabase.from('nail_techs').select('*').order('name')
    return data ?? []
  },

  async addTech(data) {
    const { data: tech } = await supabase.from('nail_techs').insert(data).select().single()
    return tech
  },

  async updateTech(id, data) {
    await supabase.from('nail_techs').update(data).eq('id', id)
  },

  /** Mark a tech inactive / active again (is_active). Throws on error. */
  async setTechArchived(id, archived) {
    const { error } = await supabase.from('nail_techs').update({ is_active: !archived }).eq('id', id)
    if (error) throw error
  },

  /** A tech's services from now on in appointments that are still going ahead. */
  async getTechUpcomingItems(techId) {
    const { data, error } = await supabase
      .from('appointment_items')
      .select('start_at, service_name, appointments!inner(id, customer_name, status)')
      .eq('tech_id', techId)
      .gte('start_at', new Date().toISOString())
      .in('appointments.status', ['pending', 'booked', 'arrived', 'started'])
      .order('start_at')
      .limit(50)
    if (error) throw error
    return data ?? []
  },

  // ── Walk-in checkout (migration 201) ───────────────────────────────────────
  /** Check a tech's 4-digit PIN. Returns { ok, locked }. A tech with no PIN always passes. */
  async verifyTechPin(techId, pin) {
    const { data, error } = await supabase.rpc('kiosk_verify_tech_pin', { p_tech: techId, p_pin: String(pin ?? '') })
    if (error) {
      if (String(error.message).includes('KIOSK_LOCKED')) return { ok: false, locked: true }
      throw new Error(error.message)
    }
    return { ok: data === true, locked: false }
  },

  /** Whose PIN is this? { tech: {id, name} | null, locked } (needs migration 057). */
  async identifyPin(pin) {
    const { data, error } = await supabase.rpc('kiosk_identify_pin', { p_pin: String(pin ?? '') })
    if (error) {
      if (String(error.message).includes('KIOSK_LOCKED')) return { tech: null, locked: true }
      throw new Error(error.message)
    }
    return { tech: data ?? null, locked: false }
  },

  /** Owner sets (4 digits) or clears ('' / null) a tech's checkout PIN. */
  async setTechPin(techId, pin) {
    const { error } = await supabase.rpc('kiosk_set_tech_pin', { p_tech: techId, p_pin: pin || null })
    if (error) throw new Error(error.message)
  },

  /** Owner/manager sets (4–8 digits) or clears ('' / null) the shared access code. */
  async setAccessCode(code) {
    const { error } = await supabase.rpc('kiosk_set_access_code', { p_code: code || null })
    if (error) throw new Error(error.message)
  },

  /** Check the owner-only void code (cancel a started service, undo after the free minute). */
  async verifyVoidCode(code) {
    const { data, error } = await supabase.rpc('kiosk_verify_void_code', { p_code: String(code ?? '') })
    if (error) {
      if (String(error.message).includes('KIOSK_LOCKED')) return { ok: false, locked: true }
      throw new Error(error.message)
    }
    return { ok: data === true, locked: false }
  },

  /** Owner sets (4–8 digits) or clears ('' / null) the void code. */
  async setVoidCode(code) {
    const { error } = await supabase.rpc('kiosk_set_void_code', { p_code: code || null })
    if (error) throw new Error(error.message)
  },

  /** Services cancelled from the checkout's In progress list on one salon day (for the Daily Close). */
  async getCheckoutCancellations(date) {
    const { data, error } = await supabase.from('appointments')
      .select('id, customer_name, cancel_reason, cancelled_at, total_price, items:appointment_items(service_name, tech_id)')
      .eq('status', 'cancelled').like('cancel_reason', 'Cancelled at checkout%')
      .gte('cancelled_at', salonToUtc(date, 0).toISOString()).lt('cancelled_at', salonToUtc(addDays(date, 1), 0).toISOString())
      .order('cancelled_at')
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /** Check the shared price/discount access code. Returns { ok, locked }. */
  async verifyAccessCode(code) {
    const { data, error } = await supabase.rpc('kiosk_verify_access_code', { p_code: String(code ?? '') })
    if (error) {
      if (String(error.message).includes('KIOSK_LOCKED')) return { ok: false, locked: true }
      throw new Error(error.message)
    }
    return { ok: data === true, locked: false }
  },

  /**
   * "Undo last sale" on the checkout: void (never delete) the slip, put any gift
   * card money back and take the visit off the client. Throws on failure.
   */
  async undoCheckoutSale(slipId, appointmentId = null, reason = '') {
    const slip = await db.getSlip(slipId)
    if (!slip) throw new Error('Sale not found')
    if (slip.is_voided) return
    const giftHandled = await db.reverseGiftCardsForSlip(slipId) // first: refuses when the card this sale sold was already used
    const { error } = await supabase.from('slips')
      .update({ is_voided: true, void_reason: reason ? `Undone at checkout: ${reason}` : 'Undone at checkout' }).eq('id', slipId)
    if (error) throw new Error(error.message)
    await db.revokeReferralForSlip(slipId)
    const gc = Number(slip.payment_gift_card) || 0
    // (074 gives the balance back through reverseGiftCardsForSlip above; this is the old way for databases without it)
    if (gc > 0 && slip.gift_card_number && !giftHandled) {
      const { data: card } = await supabase.from('gift_cards').select('remaining_balance').eq('code', slip.gift_card_number).maybeSingle()
      if (card) await supabase.from('gift_cards').update({ remaining_balance: Math.round((Number(card.remaining_balance) + gc) * 100) / 100 }).eq('code', slip.gift_card_number)
    }
    // Take back the loyalty credits this sale earned
    const earned = Number(slip.loyalty_credits_earned) || 0
    if (earned > 0 && slip.clientId) {
      const { data: c } = await supabase.from('clients').select('referral_credits').eq('id', slip.clientId).maybeSingle()
      if (c) await supabase.from('clients').update({ referral_credits: Math.max(0, (c.referral_credits || 0) - earned) }).eq('id', slip.clientId)
    }
    // Give back the credits the client spent on this sale
    const spent = Number(slip.referral_credits_used) || 0
    if (spent > 0 && slip.clientId) {
      const { data: c } = await supabase.from('clients').select('referral_credits').eq('id', slip.clientId).maybeSingle()
      if (c) await supabase.from('clients').update({ referral_credits: (c.referral_credits || 0) + spent }).eq('id', slip.clientId)
    }
    // A sale that paid a calendar appointment: put the appointment back in the chair.
    if (appointmentId) {
      await supabase.from('appointments').update({ status: 'started', slip_id: null }).eq('id', appointmentId)
    }
    if (slip.clientId) {
      const { data: c } = await supabase.from('clients').select('visit_count').eq('id', slip.clientId).maybeSingle()
      if (c) await supabase.from('clients').update({ visit_count: Math.max(0, (c.visit_count || 0) - 1) }).eq('id', slip.clientId)
    }
  },

  // ── Services ───────────────────────────────────────────────────────────────
  /** { [userId]: name } for every staff login (names are readable by all staff). */
  async getUserNames() {
    const { data } = await supabase.from('user_profiles').select('id, name')
    return Object.fromEntries((data ?? []).map(u => [u.id, u.name || '']))
  },

  async getServices() {
    const { data } = await supabase.from('service_catalog').select('*').order('category').order('name')
    return data ?? []
  },

  /** Does service_catalog have the Vietnamese-name column (walk-in migration 201)? False on a core database. */
  async hasNameVi() {
    const { error } = await supabase.from('service_catalog').select('name_vi').limit(1)
    return !error
  },

  async addService(data) {
    const { data: svc } = await supabase.from('service_catalog').insert(data).select().single()
    return svc
  },

  async updateService(id, data) {
    await supabase.from('service_catalog').update(data).eq('id', id)
  },

  /**
   * Resize + upload a photo for one service (migration 037) and point
   * service_catalog.image_url at it. Owner only — enforced by storage RLS.
   * A fresh timestamped path each time, so an old cached copy of the public
   * URL never shows a stale photo after a replace.
   */
  async uploadServiceImage(serviceId, file) {
    const blob = await resizeImageForUpload(file)
    const path = `${serviceId}/${Date.now()}.jpg`
    const { error: upErr } = await supabase.storage.from('service-images')
      .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
    if (upErr) throw new Error(upErr.message)
    const { data: pub } = supabase.storage.from('service-images').getPublicUrl(path)
    const { error } = await supabase.from('service_catalog').update({ image_url: pub.publicUrl }).eq('id', serviceId)
    if (error) throw new Error(error.message)
    return pub.publicUrl
  },

  /**
   * Salon logo for client emails: resized (max 600px, PNG keeps transparency),
   * uploaded to the public service-images bucket under branding/, and saved
   * as app_settings.salon_logo_url. Returns the public URL.
   */
  async uploadSalonLogo(file) {
    const blob = await resizeImageForUpload(file, { maxDim: 600, keepTransparency: true })
    const ext = blob.type === 'image/png' ? 'png' : 'jpg'
    const path = `branding/logo-${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from('service-images')
      .upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
    if (upErr) throw new Error(upErr.message)
    const { data: pub } = supabase.storage.from('service-images').getPublicUrl(path)
    await db.updateSettings({ salon_logo_url: pub.publicUrl })
    return pub.publicUrl
  },

  /** Tech photo (migration 042): resized, public bucket under techs/, fresh path each time. Owner only. */
  async uploadTechPhoto(techId, file) {
    const blob = await resizeImageForUpload(file, { maxDim: 600 })
    const path = `techs/${techId}/${Date.now()}.jpg`
    const { error: upErr } = await supabase.storage.from('service-images')
      .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
    if (upErr) throw new Error(upErr.message)
    const { data: pub } = supabase.storage.from('service-images').getPublicUrl(path)
    const { error } = await supabase.from('nail_techs').update({ photo_url: pub.publicUrl }).eq('id', techId)
    if (error) throw new Error(/photo_url/.test(error.message) ? 'Run database update 042 first (tech photos).' : error.message)
    return pub.publicUrl
  },

  async removeTechPhoto(techId) {
    const { error } = await supabase.from('nail_techs').update({ photo_url: null }).eq('id', techId)
    if (error) throw new Error(error.message)
  },

  async removeServiceImage(serviceId) {
    const { error } = await supabase.from('service_catalog').update({ image_url: null }).eq('id', serviceId)
    if (error) throw new Error(error.message)
  },

  /** Like updateService, but returns the error message (or null) instead of swallowing it. */
  async updateServiceStrict(id, data) {
    const { error } = await supabase.from('service_catalog').update(data).eq('id', id)
    return error ? error.message : null
  },

  // ── Categories & category-level add-ons (migration 036) ────────────────────
  async getServiceCategories() {
    const { data } = await supabase.from('service_categories').select('*').order('sort_order').order('name')
    return data ?? []
  },
  async getMainCategoryAddons() {
    const { data } = await supabase.from('main_category_addons').select('*')
    return data ?? []
  },
  async getCategoryAddonExclusions() {
    const { data } = await supabase.from('main_category_addon_exclusions').select('*')
    return data ?? []
  },
  /**
   * Create any category rows missing for the given names (e.g. categories a
   * CRM import or a manual add just created with no service_categories row
   * yet). Seeds is_addon from the name (isAddonCategory) so a category like
   * "Add Ons" keeps working as an add-on category the moment its row is
   * created — not silently flipped to a main because the row defaults false.
   */
  async ensureCategories(names) {
    const list = [...new Set(names.filter(Boolean))]
    if (!list.length) return
    const rows = list.map(name => ({ name, is_addon: isAddonCategory(name) }))
    await supabase.from('service_categories').upsert(rows, { onConflict: 'name', ignoreDuplicates: true })
  },
  /** Delete a category row (the UI only offers this for categories with no services). */
  async deleteCategory(id) {
    const { error } = await supabase.from('service_categories').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },
  async saveCategory(id, patch) {
    const { error } = await supabase.from('service_categories').update(patch).eq('id', id)
    if (error) throw new Error(error.message)
  },
  /**
   * Create category rows for `names` if missing (seeded is_addon from the name,
   * see ensureCategories), then force is_addon for any name in `overrides` —
   * used by the appointment import wizard once the owner has confirmed which
   * loosely "add-on-looking" categories (e.g. "Nail Art Add-Ons") really are.
   */
  async setCategoryAddonFlags(names, overrides = {}) {
    await db.ensureCategories(names)
    const entries = Object.entries(overrides)
    if (!entries.length) return
    const cats = await db.getServiceCategories()
    for (const [name, isAddon] of entries) {
      const cat = cats.find(c => c.name === name)
      if (cat && cat.is_addon !== isAddon) await db.saveCategory(cat.id, { is_addon: isAddon })
    }
  },
  /** Rename a category everywhere (its services + the category row). */
  async renameCategory(oldName, newName) {
    const to = newName.trim()
    if (!to || to === oldName) return
    let { error } = await supabase.from('service_catalog').update({ category: to }).eq('category', oldName)
    if (error) throw new Error(error.message)
    ;({ error } = await supabase.from('service_categories').update({ name: to }).eq('name', oldName))
    if (error) throw new Error(error.message)
  },
  /** Replace which add-on categories a main category offers. */
  async setMainCategoryAddons(mainCatId, addonCatIds) {
    await supabase.from('main_category_addons').delete().eq('main_category_id', mainCatId)
    if (addonCatIds.length) {
      const rows = addonCatIds.map(id => ({ main_category_id: mainCatId, addon_category_id: id }))
      const { error } = await supabase.from('main_category_addons').insert(rows)
      if (error) throw new Error(error.message)
    }
  },
  /** Replace which add-on services a main category excludes. */
  async setCategoryExclusions(mainCatId, serviceIds) {
    await supabase.from('main_category_addon_exclusions').delete().eq('main_category_id', mainCatId)
    if (serviceIds.length) {
      const rows = serviceIds.map(id => ({ main_category_id: mainCatId, addon_service_id: id }))
      const { error } = await supabase.from('main_category_addon_exclusions').insert(rows)
      if (error) throw new Error(error.message)
    }
  },

  // ── Service add-on links (migration 035) ───────────────────────────────────
  /** All main→add-on links: [{ main_service_id, addon_service_id, sort_order }]. */
  async getServiceAddons() {
    const { data } = await supabase.from('service_addons').select('*').order('sort_order')
    return data ?? []
  },

  /** Replace the add-ons offered by one main service (ordered). */
  async setServiceAddons(mainId, addonIds) {
    await supabase.from('service_addons').delete().eq('main_service_id', mainId)
    if (addonIds.length) {
      const rows = addonIds.map((id, i) => ({ main_service_id: mainId, addon_service_id: id, sort_order: i }))
      const { error } = await supabase.from('service_addons').insert(rows)
      if (error) throw new Error(error.message)
    }
  },

  async deleteService(id) {
    await supabase.from('service_catalog').delete().eq('id', id)
  },

  // ── Clients ────────────────────────────────────────────────────────────────
  async getClients() {
    const PAGE = 1000
    const all = []
    let from = 0
    while (true) {
      const { data } = await supabase.from('clients').select('*').order('name').range(from, from + PAGE - 1)
      if (!data || data.length === 0) break
      all.push(...data)
      if (data.length < PAGE) break
      from += PAGE
    }
    return all
  },

  /** Map(clientId -> total paid on non-voided slips, tax included, tips not). Manager+ only in practice (RLS hides other slips from techs). */
  async getClientSpend() {
    const spend = new Map()
    const PAGE = 1000
    for (let start = 0; ; start += PAGE) {
      const { data, error } = await supabase.from('slips').select('client_id, total, is_voided').not('client_id', 'is', null).order('id').range(start, start + PAGE - 1)
      if (error) throw new Error(error.message)
      for (const r of data ?? []) if (!r.is_voided) spend.set(r.client_id, (spend.get(r.client_id) || 0) + (Number(r.total) || 0))
      if (!data || data.length < PAGE) break
    }
    return spend
  },

  /** Clients -> Reviews: recent visits with the client's email state and any review request already sent (migration 070). */
  async getReviewVisits(days = 45) {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
    const { data: slips, error } = await supabase.from('slips')
      .select('id, date, client_id, client_name, is_voided, line_items:slip_line_items(service_name)')
      .eq('is_voided', false).not('client_id', 'is', null).gte('date', since).order('date', { ascending: false }).limit(300)
    if (error) throw new Error(error.message)
    const ids = [...new Set((slips ?? []).map(s => s.client_id))]
    const { data: clients } = ids.length ? await supabase.from('clients').select('id, name, email, marketing_consent_source').in('id', ids) : { data: [] }
    const byClient = new Map((clients ?? []).map(c => [c.id, c]))
    const { data: reqs, error: rErr } = (slips ?? []).length
      ? await supabase.from('review_requests').select('*').in('slip_id', slips.map(s => s.id)) : { data: [] }
    const bySlip = new Map((reqs ?? []).map(r => [r.slip_id, r]))
    const list = (slips ?? []).map(s => {
      const c = byClient.get(s.client_id)
      return {
        slipId: s.id, date: s.date, clientName: c?.name || s.client_name || 'Client',
        services: [...new Set((s.line_items ?? []).map(l => l.service_name).filter(Boolean))].join(', '),
        request: bySlip.get(s.id) ?? null, blocked: reviewBlocked(c),
      }
    })
    return { migrated: !rErr, list }
  },
  async markReviewDone(id, done) {
    const { error } = await supabase.rpc('mark_review_done', { p_id: id, p_done: !!done })
    if (error) throw new Error(error.message)
  },

  async getNextClientId() {
    // Auto-generated IDs stay below 100,000,000 to avoid overlap with imported client IDs
    const { data } = await supabase
      .from('clients')
      .select('client_id_number')
      .lt('client_id_number', 100000000)
      .order('client_id_number', { ascending: false })
      .limit(1)
      .maybeSingle()
    return (data?.client_id_number ?? 0) + 1
  },

  async bulkAddClients(clients) {
    const CHUNK = 500
    let added = 0
    let skipped = 0
    const failed = []
    for (let i = 0; i < clients.length; i += CHUNK) {
      const chunk = clients.slice(i, i + CHUNK).map(c => ({
        ...c,
        visit_count: c.visit_count ?? 0, // imports can carry past visits
        visit_dates: [],
      }))
      const { error } = await supabase.from('clients').insert(chunk)
      if (!error) {
        added += chunk.length
      } else {
        // Chunk failed (likely a duplicate) — retry one-by-one to skip only the conflicts
        for (const row of chunk) {
          const { error: rowErr } = await supabase.from('clients').insert(row)
          if (!rowErr) {
            added++
          } else if (rowErr.code === '23505') {
            skipped++ // duplicate client_id_number — silently skip
          } else {
            failed.push(row.name)
          }
        }
      }
    }
    return { added, skipped, failed }
  },

  async addClient(data) {
    const clientIdNumber = data.client_id_number ?? await db.getNextClientId()
    const { data: client } = await supabase
      .from('clients')
      .insert({ ...data, visit_count: 0, visit_dates: [], client_id_number: clientIdNumber })
      .select()
      .single()
    return client
  },

  async updateClient(id, data, oldEmail = null) {
    const { error } = await supabase.from('clients').update(data).eq('id', id)
    if (error) throw new Error(error.message)
    // A corrected email also goes on this client's upcoming bookings, which keep their own copy
    // (reminders and cancellation notices use it). Best effort: the client record is already saved.
    if (data.email && oldEmail && data.email.toLowerCase() !== oldEmail.toLowerCase()) {
      await supabase.from('appointments').update({ customer_email: data.email })
        .eq('client_id', id).in('status', ['pending', 'booked']).then(() => {}, () => {})
    }
  },

  /** Staff set a client's favourite techs on their behalf (migration 032) —
   * same cap of 3 as the client's own picker on "My Appointments". */
  async setPreferredTechs(clientId, techIds) {
    const { error } = await supabase.from('clients').update({ preferred_tech_ids: techIds.slice(0, 3) }).eq('id', clientId)
    if (error) throw new Error(error.message)
  },

  async getSlipCountByClient(clientId) {
    const { count } = await supabase
      .from('slips')
      .select('id', { count: 'exact', head: true })
      .eq('client_id', clientId)
      .eq('is_voided', false)
    return count ?? 0
  },

  /** Staff record the client's marketing consent given in person (migration 032, CASL). */
  async setMarketingConsent(clientId, optIn) {
    const { data, error } = await supabase.from('clients').update({
      marketing_opt_in: !!optIn,
      marketing_consent_at: new Date().toISOString(),
      marketing_consent_source: 'staff',
    }).eq('id', clientId).select('marketing_consent_at, marketing_consent_source').single()
    if (error) throw new Error(error.message)
    return data
  },

  /** When the client created an online account, or null (migration 031; front desk only). */
  async getClientAccount(clientId) {
    const { data, error } = await supabase.rpc('client_account_created', { p_client_id: clientId })
    if (error) throw new Error(error.message)
    return data ?? null
  },

  /** Ids of clients whose online-account email is verified (migration 046). Empty if not available. */
  async getVerifiedClientIds() {
    const { data, error } = await supabase.rpc('client_verified_ids')
    if (error) return []
    return (data ?? []).map(r => (typeof r === 'string' ? r : Object.values(r)[0]))
  },

  /** Writes "exported <what>" to the owner's activity log (migration 048). Never blocks the export. */
  async logExport(what) {
    try { await supabase.rpc('log_export', { p_what: what }) } catch { /* older database: no log */ }
  },

  async resetClientAccount(clientId) {
    const { error } = await supabase.rpc('reset_client_account', { p_client_id: clientId })
    if (error) throw new Error(error.message)
  },

  async mergeClients(keepId, dropId, { name, phone, email, notes }) {
    const [{ data: keeper }, { data: dropper }] = await Promise.all([
      supabase.from('clients').select('*').eq('id', keepId).single(),
      supabase.from('clients').select('*').eq('id', dropId).single(),
    ])
    if (!keeper || !dropper) throw new Error('Client not found')

    // Re-point all slips from the duplicate to the keeper
    await supabase.from('slips')
      .update({ client_id: keepId, client_name: name })
      .eq('client_id', dropId)

    // Re-point any referral references
    await supabase.from('slips')
      .update({ referral_referrer_id: keepId })
      .eq('referral_referrer_id', dropId)

    // Re-point appointments (they'd otherwise lose their client on delete)
    await supabase.from('appointments').update({ client_id: keepId }).eq('client_id', dropId)

    // Keep the duplicate's online account if the keeper has none (migration 031)
    await supabase.rpc('move_client_account', { p_from: dropId, p_to: keepId }).then(() => {}, () => {})

    // Merge visit dates: union, sorted newest-first, cap at 5
    const allDates = [...new Set([
      ...(keeper.visit_dates ?? []),
      ...(dropper.visit_dates ?? []),
    ])].sort().reverse().slice(0, 5)

    const lastVisit = [keeper.last_visit_date, dropper.last_visit_date]
      .filter(Boolean).sort().reverse()[0] ?? null

    await supabase.from('clients').update({
      name,
      // Phone / email already on the kept client stay as they are (migration 045 locks them);
      // the duplicate's value only fills a blank
      phone:            keeper.phone ? keeper.phone : (phone || null),
      email:            keeper.email ? keeper.email : (email || null),
      notes:            notes  || null,
      visit_count:      (keeper.visit_count      || 0) + (dropper.visit_count      || 0),
      visit_dates:      allDates,
      last_visit_date:  lastVisit,
      referral_credits: (keeper.referral_credits || 0) + (dropper.referral_credits || 0),
    }).eq('id', keepId)

    await supabase.from('clients').delete().eq('id', dropId)
  },

  async getReferralData() {
    const [
      { data: creditClients },
      { data: activitySlips },
      { data: allLoyaltySlips },
    ] = await Promise.all([
      supabase.from('clients').select('id, name, referral_credits').gt('referral_credits', 0).order('referral_credits', { ascending: false }),
      supabase.from('slips').select('id, date, client_name, loyalty_credits_earned, referral_credits_used, referral_discount_amount').or('loyalty_credits_earned.gt.0,referral_credits_used.gt.0').eq('is_voided', false).order('date', { ascending: false }).limit(25),
      supabase.from('slips').select('referral_discount_amount, loyalty_credits_earned').eq('is_voided', false).or('loyalty_credits_earned.gt.0,referral_discount_amount.gt.0'),
    ])

    const totalCredits   = (creditClients ?? []).reduce((s, c) => s + (c.referral_credits || 0), 0)
    const totalEarned    = (allLoyaltySlips ?? []).reduce((s, sl) => s + (sl.loyalty_credits_earned || 0), 0)
    const totalDiscounts = parseFloat(((allLoyaltySlips ?? []).reduce((s, sl) => s + (sl.referral_discount_amount || 0), 0)).toFixed(2))

    return {
      creditClients:  creditClients ?? [],
      activity:       activitySlips ?? [],
      totalCredits,
      totalEarned,
      totalDiscounts,
    }
  },

  // ── Referral bonus (migration 073): who sent this new client; the reward is paid when their first visit is paid ──
  async setReferrer(clientId, phone) {
    const { data, error } = await supabase.rpc('set_client_referrer', { p_client_id: clientId, p_referrer_phone: String(phone ?? '') })
    if (error) throw new Error(/set_client_referrer/.test(error.message) && /find the function|schema cache/i.test(error.message) ? 'Run migration 073 in the database first.' : error.message)
    return data
  },
  /**
   * An ONLINE booking made by client A was handed over to a different (new) client: A becomes their referrer (the database re-checks
   * every safeguard; credits are paid later, after the new client's paid visit + verified email). Best effort, never throws.
   */
  async referByBooker(newClientId, bookerId) {
    try {
      if (!newClientId || !bookerId || newClientId === bookerId) return false
      const { data, error } = await supabase.rpc('set_referrer_from_booking', { p_new_client: newClientId, p_booker: bookerId })
      return error ? false : !!data
    } catch { return false }
  },
  /** Checkout: email this client a sign-up link (the account they create verifies their email). { ok, reason? } */
  async inviteClient(clientId) { return waitlistPost('client-invite', { clientId }) },
  async getReferrerName(clientId) {
    const { data: c } = await supabase.from('clients').select('referred_by_id').eq('id', clientId).maybeSingle()
    if (!c?.referred_by_id) return ''
    const { data: r } = await supabase.from('clients').select('name').eq('id', c.referred_by_id).maybeSingle()
    return r?.name ?? ''
  },
  /** After a slip is saved: pays the referrer when it is the referred client's first paid visit (best effort, 0 = nothing due). */
  async awardReferralForSlip(slipId) {
    const { data, error } = await supabase.rpc('award_referral_for_slip', { p_slip_id: slipId })
    return error ? 0 : (data ?? 0)
  },
  async revokeReferralForSlip(slipId) {
    const { data, error } = await supabase.rpc('revoke_referral_for_slip', { p_slip_id: slipId })
    return error ? 0 : (data ?? 0)
  },

  async awardLoyaltyCredits(clientId, count) {
    if (!count || count <= 0) return
    const { data } = await supabase.from('clients').select('referral_credits').eq('id', clientId).maybeSingle()
    if (!data) return
    await supabase.from('clients').update({ referral_credits: (data.referral_credits || 0) + count }).eq('id', clientId)
  },

  async redeemReferralCredits(clientId, count) {
    const { data } = await supabase.from('clients').select('referral_credits').eq('id', clientId).maybeSingle()
    if (!data) return
    await supabase.from('clients').update({ referral_credits: Math.max(0, (data.referral_credits || 0) - count) }).eq('id', clientId)
  },

  /** Which of these clients are on their first visit (no completed appointment or slip yet)? Set of ids (migration 055; empty if it isn't run). */
  async getNewClientIds(clientIds) {
    const ids = [...new Set((clientIds ?? []).filter(Boolean))]
    if (!ids.length) return new Set()
    const { data, error } = await supabase.rpc('clients_first_visit', { p_ids: ids })
    if (error) return new Set()
    return new Set(data ?? [])
  },

  /** Owner only (enforced in the database, migration 052): add loyalty credits to a client. Returns the new balance. */
  async addClientCredits(clientId, count, note = '') {
    const { data, error } = await supabase.rpc('adjust_client_credits', { p_client_id: clientId, p_delta: count, p_note: note || null })
    if (error) throw new Error(error.message)
    return data
  },

  /** Set every client's loyalty credits back to 0. Returns { clients } = how many had credits. */
  async resetAllLoyaltyCredits() {
    const { data, error } = await supabase
      .from('clients')
      .update({ referral_credits: 0 })
      .gt('referral_credits', 0)
      .select('id')
    if (error) throw new Error(error.message)
    return { clients: data?.length ?? 0 }
  },

  async incrementVisit(clientId) {
    const today = torontoToday()
    const { data: client } = await supabase
      .from('clients')
      .select('visit_count, visit_dates')
      .eq('id', clientId)
      .single()
    if (!client) return
    const existing = client.visit_dates ?? []
    const updated = [today, ...existing.filter(d => d !== today)].slice(0, 5)
    await supabase.from('clients').update({
      visit_count:     (client.visit_count || 0) + 1,
      last_visit_date: today,
      visit_dates:     updated,
    }).eq('id', clientId)
  },

  // ── Discount Presets ───────────────────────────────────────────────────────
  async getDiscountPresets() {
    const { data } = await supabase.from('discount_presets').select('*').order('sort_order').order('name')
    return data ?? []
  },

  async addDiscountPreset(data) {
    const { data: preset } = await supabase.from('discount_presets').insert(data).select().single()
    return preset
  },

  async updateDiscountPreset(id, data) {
    await supabase.from('discount_presets').update(data).eq('id', id)
  },

  async deleteDiscountPreset(id) {
    await supabase.from('discount_presets').delete().eq('id', id)
  },

  // ── Booking: tech ↔ service qualifications ─────────────────────────────────
  async getTechServices() {
    const { data, error } = await supabase.from('tech_services').select('tech_id, service_id')
    if (error) throw new Error(error.message)
    return data ?? []
  },

  async setTechServices(techId, serviceIds) {
    const { error: delErr } = await supabase.from('tech_services').delete().eq('tech_id', techId)
    if (delErr) throw new Error(delErr.message)
    if (serviceIds.length === 0) return
    const { error } = await supabase
      .from('tech_services')
      .insert(serviceIds.map(service_id => ({ tech_id: techId, service_id })))
    if (error) throw new Error(error.message)
  },

  async setServiceTechs(serviceId, techIds) {
    const { error: delErr } = await supabase.from('tech_services').delete().eq('service_id', serviceId)
    if (delErr) throw new Error(delErr.message)
    if (techIds.length === 0) return
    const { error } = await supabase
      .from('tech_services')
      .insert(techIds.map(tech_id => ({ tech_id, service_id: serviceId })))
    if (error) throw new Error(error.message)
  },

  // ── Booking: shifts & time off ─────────────────────────────────────────────
  /** Everything needed to resolve shifts for dates in [from, to]. */
  /** Everything the fair-share tech suggestion needs for one date (see utils/dayLoad.mjs). */
  async getDayLoad(date) {
    const fromIso = salonToUtc(date, 0).toISOString()
    const toIso = salonToUtc(addDays(date, 1), 0).toISOString()
    const [shiftData, items, blocks, slips, settings, services, checkins] = await Promise.all([
      db.getShiftData(date, date),
      // * so this still works before migration 058 adds `flexible`
      supabase.from('appointment_items').select('*, appointment:appointments(status, slip_id)')
        .eq('active', true).lt('start_at', toIso).gt('end_at', fromIso),
      supabase.from('blocked_times').select('tech_id, start_at, end_at').lt('start_at', toIso).gt('end_at', fromIso),
      // line items as * so this still works before migration 205 adds tech_requested
      supabase.from('slips').select('id, date, created_at, is_voided, line_items:slip_line_items(*)').eq('date', date),
      // Staff recommendation mode + Turn rotation settings
      supabase.from('app_settings').select('key, value').in('key', ['tech_suggest_mode', 'turn_system', 'flexible_any', 'booking_cleanup_min', ...Object.values(ROTATION_KEYS)]),
      supabase.from('service_catalog').select('id, duration_min'),
      db.getCheckins(date),
    ])
    for (const r of [items, blocks, slips, services]) if (r.error) throw new Error(r.error.message)
    return {
      shiftData, items: items.data ?? [], blocks: blocks.data ?? [], slips: slips.data ?? [],
      mode: effectiveSuggestMode(Object.fromEntries((settings.data ?? []).map(r => [r.key, r.value]))),
      rotationSettings: Object.fromEntries((settings.data ?? []).map(r => [r.key, r.value])),
      flexAny: (settings.data ?? []).find(r => r.key === 'flexible_any')?.value === 'true',
      cleanup: Number((settings.data ?? []).find(r => r.key === 'booking_cleanup_min')?.value ?? 5) || 0,
      durations: new Map((services.data ?? []).map(x => [x.id, Number(x.duration_min) || 30])),
      checkins,
    }
  },

  // ── Split a visit across two techs (utils/splitServices.mjs) ───────────────
  /** Is the owner switch on? (app_settings.split_offer, default OFF) */
  async getSplitOfferOn() {
    const { data } = await supabase.from('app_settings').select('value').eq('key', 'split_offer').maybeSingle()
    return data?.value === 'true'
  },

  /** At check-in: { apptId, guestIndex } of the first guest whose services could be split, or null (switch off, nothing flexible). */
  async findSplitOffer(apptId) {
    try {
      if (!(await db.getSplitOfferOn())) return null
      const full = await db.getAppointment(apptId)
      const byGuest = new Map()
      for (const it of full?.items ?? []) if (it.active !== false) byGuest.set(it.guest_index, [...(byGuest.get(it.guest_index) ?? []), it])
      const g = [...byGuest.entries()].find(([, its]) => its.length > 1 && its.some(i => i.flexible))
      return g ? { apptId, guestIndex: g[0] } : null
    } catch { return null }
  },

  /**
   * Best way to split one guest's services between techs so the visit ends sooner, or null.
   * opts: { guestIndex = 0, allowFixed = false (also services with a chosen tech) }
   * Returns { plan, units, date, techName, serviceName }; plan times are minutes after midnight.
   */
  async getSplitPlan(apptId, { guestIndex = 0, allowFixed = false } = {}) {
    const appt = await db.getAppointment(apptId)
    if (!appt) return null
    const mine = (appt.items ?? []).filter(i => i.active !== false && i.guest_index === guestIndex)
    if (mine.length < 2) return null
    const date = utcToSalon(mine[0].start_at).date
    const [techs, techServices, services, categories, offers, exclusions] = await Promise.all([
      db.getTechs(), db.getTechServices(), db.getServices(), db.getServiceCategories(),
      db.getMainCategoryAddons(), db.getCategoryAddonExclusions(),
    ])
    const active = techs.filter(t => t.is_active)
    const svcById = new Map(services.map(x => [x.id, x]))
    const resolver = buildAddonResolver({ services, categories, offers, exclusions })
    const dayLoad = { date, ...(await db.getDayLoad(date)), flexAny: false }
    const day = buildFairDay({ dayLoad, date, techs: active, techServices, cleanup: dayLoad.cleanup, excludeApptId: apptId })
    if (!day) return null
    // the appointment was left out of the day entirely: put its other guests back as busy time
    for (const it of appt.items ?? []) {
      if (it.active === false || it.guest_index === guestIndex || !it.tech_id) continue
      const c = day.byTech.get(it.tech_id)
      if (c) c.taken.push({ start: utcToSalon(it.start_at).minutes, end: utcToSalon(it.end_at).minutes, kind: 'appt' })
    }
    const rows = mine.map(i => ({
      id: i.id, serviceId: i.service_id, techId: i.tech_id,
      start: utcToSalon(i.start_at).minutes, end: utcToSalon(i.end_at).minutes,
      flexible: Boolean(i.flexible), requested: Boolean(i.tech_requested), price: Number(i.price) || 0,
      exclusiveGroup: svcById.get(i.service_id)?.exclusive_group || null,
    }))
    const isAddonId = id => { const sv = svcById.get(id); return sv ? resolver.isAddon(sv) : false }
    let units = unitsOf(rows, isAddonId)
    const qual = new Set(techServices.map(r => `${r.tech_id}:${r.service_id}`))
    const nowMin = date === torontoToday() ? utcToSalon(new Date()).minutes : 0
    const from = Math.max(nowMin, units[0].start)
    let plan = planSplit(day, {
      units, techId: units[0].techId, from, allowFixed,
      qualified: (t, sid) => qual.has(`${t}:${sid}`),
    })
    // By hand and nothing found: also let add-ons go to another tech on their own (a main + its add-ons is otherwise ONE unit).
    // An add-on nobody has a "who can do it" row for may be done by anyone, like online booking.
    let addonsSplit = false
    if (!plan && allowFixed) {
      const withRows = new Set(techServices.map(r => r.service_id))
      const apart = unitsOf(rows, () => false)
      if (apart.length > units.length) {
        const p2 = planSplit(day, {
          units: apart, techId: apart[0].techId, from, allowFixed,
          qualified: (t, sid) => qual.has(`${t}:${sid}`) || (isAddonId(sid) && !withRows.has(sid)),
        })
        if (p2) { plan = p2; units = apart; addonsSplit = true }
      }
    }
    if (!plan) return null
    return {
      plan, units, date, addonsSplit,
      techName: Object.fromEntries(techs.map(t => [t.id, t.name])),
      serviceName: Object.fromEntries(mine.map(i => [i.id, i.service_name])),
    }
  },

  /**
   * Carry out a plan from getSplitPlan: services that go to another tech first, then the ones that stay
   * move up. Moved services become fixed (no longer "any"). Puts everything back if one write fails.
   */
  async applySplit(apptId, { plan, units }) {
    const { data: rows, error: readErr } = await supabase.from('appointment_items').select('*').in('id', units.flatMap(u => u.itemIds))
    if (readErr) throw new Error(readErr.message)
    const byId = new Map((rows ?? []).map(r => [r.id, r]))
    const unitBy = new Map(units.map(u => [u.key, u]))
    const writes = []
    for (const p of plan.placements) {
      const u = unitBy.get(p.key)
      const delta = p.start - u.start
      if (!p.moved && delta === 0 && p.techId === u.techId) continue
      for (const id of p.itemIds) {
        const r = byId.get(id)
        const shift = iso => new Date(new Date(iso).getTime() + delta * 60000).toISOString()
        writes.push({
          id, order: p.moved ? 0 : 1, start: p.start,
          patch: { tech_id: p.techId, start_at: shift(r.start_at), end_at: shift(r.end_at), ...(p.moved ? { flexible: false } : {}) },
        })
      }
    }
    writes.sort((a, b) => a.order - b.order || a.start - b.start)
    const done = []
    for (const w of writes) {
      const { error } = await supabase.from('appointment_items').update(w.patch).eq('id', w.id)
      if (error) {
        for (const d of done.reverse()) {
          const r = byId.get(d)
          await supabase.from('appointment_items').update({ tech_id: r.tech_id, start_at: r.start_at, end_at: r.end_at, flexible: r.flexible ?? false }).eq('id', d)
        }
        if (error.code === '23P01') throw overlapError()
        throw new Error(error.message)
      }
      done.push(w.id)
    }
    return writes.length
  },

  // ── Staff check-in (Today page; Staff recommendation → wait time) ──────────
  /** tech_checkins rows for a date. [] if migration 206 hasn't been run yet. */
  async getCheckins(date) {
    const { data, error } = await supabase.from('tech_checkins').select('tech_id, date, checked_in_at').eq('date', date)
    return error ? [] : (data ?? [])
  },
  /** Check a tech in now (front desk). Checking in again keeps the first time. */
  async checkInTech(techId, date) {
    const { error } = await supabase.from('tech_checkins')
      .upsert({ tech_id: techId, date }, { onConflict: 'tech_id,date', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  },
  /** Undo a check-in made by mistake. */
  async undoCheckIn(techId, date) {
    const { error } = await supabase.from('tech_checkins').delete().eq('tech_id', techId).eq('date', date)
    if (error) throw new Error(error.message)
  },

  async getShiftData(from, to) {
    const [patterns, overrides, timeOff] = await Promise.all([
      supabase.from('tech_shift_patterns').select('*').order('start_date'),
      supabase.from('tech_shift_overrides').select('*').gte('date', from).lte('date', to),
      supabase.from('time_off').select('*').lte('start_date', to).gte('end_date', from).order('start_date'),
    ])
    const err = patterns.error || overrides.error || timeOff.error
    if (err) throw new Error(err.message)
    return { patterns: patterns.data ?? [], overrides: overrides.data ?? [], timeOff: timeOff.data ?? [] }
  },

  /**
   * Everything the owner's setup checklist needs, in one go (read-only).
   * Each count that fails to load comes back as null ("unknown"), never 0,
   * so a permissions hiccup can't make a done step look undone.
   */
  async getSetupStatus() {
    const count = async q => { const { count, error } = await q; return error ? null : (count ?? 0) }
    const [settings, techs, services, categories, techServices, patterns, logins, clients] = await Promise.all([
      db.getSettings(),
      db.getTechs(),
      db.getServices(),
      db.getServiceCategories().catch(() => []),
      db.getTechServices().catch(() => null),
      supabase.from('tech_shift_patterns').select('tech_id').then(r => (r.error ? null : r.data ?? [])),
      count(supabase.from('user_profiles').select('id', { count: 'exact', head: true })),
      count(supabase.from('clients').select('id', { count: 'exact', head: true })),
    ])
    return { settings, techs, services, categories, techServices, patterns, logins, clients }
  },

  async getShiftPatterns(techId) {
    const { data, error } = await supabase
      .from('tech_shift_patterns').select('*').eq('tech_id', techId).order('start_date')
    if (error) throw new Error(error.message)
    return data ?? []
  },

  /**
   * Save a tech's regular shifts starting from `startDate`:
   * earlier patterns end the day before, later ones are replaced.
   */
  async saveShiftPattern(techId, { startDate, repeatWeeks, shifts, endDate = null }) {
    const prevEnd = addDays(startDate, -1)

    const { error: delErr } = await supabase
      .from('tech_shift_patterns').delete().eq('tech_id', techId).gte('start_date', startDate)
    if (delErr) throw new Error(delErr.message)

    const { error: endErr } = await supabase
      .from('tech_shift_patterns').update({ end_date: prevEnd })
      .eq('tech_id', techId).lt('start_date', startDate)
      .or(`end_date.is.null,end_date.gte.${startDate}`)
    if (endErr) throw new Error(endErr.message)

    const { error } = await supabase.from('tech_shift_patterns').insert({
      tech_id: techId, start_date: startDate, end_date: endDate,
      repeat_weeks: repeatWeeks, shifts,
    })
    if (error) throw new Error(error.message)
  },

  /** Stop regular shifts from `fromDate` onwards (tech leaves / schedule cleared). */
  async endShiftPatterns(techId, fromDate) {
    const { error: delErr } = await supabase
      .from('tech_shift_patterns').delete().eq('tech_id', techId).gte('start_date', fromDate)
    if (delErr) throw new Error(delErr.message)
    const { error } = await supabase
      .from('tech_shift_patterns').update({ end_date: addDays(fromDate, -1) })
      .eq('tech_id', techId)
      .or(`end_date.is.null,end_date.gte.${fromDate}`)
    if (error) throw new Error(error.message)
  },

  async setShiftOverride(techId, date, shifts) {
    const { error } = await supabase
      .from('tech_shift_overrides')
      .upsert({ tech_id: techId, date, shifts }, { onConflict: 'tech_id,date' })
    if (error) throw new Error(error.message)
  },

  async clearShiftOverride(techId, date) {
    const { error } = await supabase
      .from('tech_shift_overrides').delete().eq('tech_id', techId).eq('date', date)
    if (error) throw new Error(error.message)
  },

  /** techId: a tech's id, null for business-closed dates, undefined for all. */
  async getTimeOff(techId, fromDate) {
    let q = supabase.from('time_off').select('*').order('start_date')
    if (techId === null) q = q.is('tech_id', null)
    else if (techId) q = q.eq('tech_id', techId)
    if (fromDate) q = q.gte('end_date', fromDate)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return data ?? []
  },

  async addTimeOff({ techId = null, startDate, endDate, reason }) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('time_off').insert({
      tech_id: techId, start_date: startDate, end_date: endDate,
      reason: reason || null, created_by: user?.id ?? null,
    }).select().single()
    if (error) throw new Error(error.message)
    return data
  },

  async deleteTimeOff(id) {
    const { error } = await supabase.from('time_off').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },

  // ── Booking: appointments ─────────────────────────────────────────────────
  /**
   * Staff activity log (owner only — written by database triggers, migration 024).
   * Returns { rows, missing } — missing = the table doesn't exist yet.
   */
  async getActivity(fromIso, toIso, { flaggedOnly = false, limit = 1000 } = {}) {
    let q = supabase.from('activity_log').select('*').gte('at', fromIso).lt('at', toIso)
      .order('at', { ascending: false }).limit(limit)
    if (flaggedOnly) q = q.eq('flagged', true)
    const { data, error } = await q
    if (error) {
      if (/activity_log/.test(error.message) || error.code === '42P01' || error.code === 'PGRST205') return { rows: [], missing: true }
      throw new Error(error.message)
    }
    return { rows: data ?? [], missing: false }
  },

  /** Save a service's one-tap prices. Returns the error message (or null). */
  async setQuickPrices(serviceId, prices) {
    const { error } = await supabase.from('service_catalog').update({ quick_prices: prices }).eq('id', serviceId)
    return error ? error.message : null
  },

  /**
   * Appointments (with all their items) that have any item in [fromIso, toIso),
   * plus blocked times in that range. Cancelled appointments are left out.
   */
  async getCalendarData(fromIso, toIso) {
    const [itemsRes, blocksRes] = await Promise.all([
      supabase.from('appointment_items').select('appointment_id')
        .lt('start_at', toIso).gt('end_at', fromIso),
      supabase.from('blocked_times').select('*')
        .lt('start_at', toIso).gt('end_at', fromIso).order('start_at'),
    ])
    if (itemsRes.error) throw new Error(itemsRes.error.message)
    if (blocksRes.error) throw new Error(blocksRes.error.message)
    const ids = [...new Set((itemsRes.data ?? []).map(r => r.appointment_id))]
    let appointments = []
    if (ids.length) {
      const { data, error } = await supabase
        .from('appointments').select(APPT_SELECT)
        .in('id', ids).neq('status', 'cancelled')
      if (error) throw new Error(error.message)
      appointments = (data ?? []).map(sortApptItems)
    }
    return { appointments, blocks: blocksRes.data ?? [] }
  },

  /** Every appointment (any status) with a service starting in [fromIso, toIso). For reports. */
  async getAppointmentsForReport(fromIso, toIso) {
    const ids = new Set()
    const PAGE = 1000
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('appointment_items').select('appointment_id')
        .gte('start_at', fromIso).lt('start_at', toIso).range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      data.forEach(r => ids.add(r.appointment_id))
      if (data.length < PAGE) break
    }
    const all = [...ids]
    const out = []
    for (let i = 0; i < all.length; i += 150) {
      const { data, error } = await supabase.from('appointments').select(APPT_SELECT).in('id', all.slice(i, i + 150))
      if (error) throw new Error(error.message)
      out.push(...(data ?? []))
    }
    return out
  },

  /** Appointments that have started (in the chair) but are not checked out yet. */
  async getStartedAppointments(pinId = null) {
    const { data, error } = await supabase.from('appointments').select(APPT_SELECT)
      .eq('status', 'started').order('updated_at', { ascending: true }).limit(100)
    if (error) throw new Error(error.message)
    const started = (data ?? []).map(sortApptItems)

    // Plus booked / arrived appointments whose time has passed today, or that start within the next 20 minutes (utils/inProgress.mjs).
    // Their status is left alone; only the list changes.
    const now = new Date()
    const back = new Date(`${torontoToday()}T12:00:00Z`); back.setUTCDate(back.getUTCDate() - PREVIOUS_DAYS)
    const { data: its } = await supabase.from('appointment_items').select('appointment_id')
      .gte('start_at', salonToUtc(back.toISOString().slice(0, 10), 0).toISOString()).lte('start_at', new Date(now.getTime() + SOON_MIN * 60000).toISOString()).limit(1000)
    const ids = [...new Set((its ?? []).map(i => i.appointment_id))].filter(id => !started.some(a => a.id === id))
    let candidates = []
    for (let i = 0; i < ids.length; i += 150) {
      const { data: rows } = await supabase.from('appointments').select(APPT_SELECT)
        .in('status', DUE_STATUSES).in('id', ids.slice(i, i + 150))
      candidates = candidates.concat((rows ?? []).map(sortApptItems))
    }
    const list = inProgressList(started, candidates, now.getTime())
    // Calendar → Checkout for a booking that is still hours away: list it anyway (as "starting soon") so it can be selected here
    if (pinId && !list.some(a => a.id === pinId)) {
      const { data: row } = await supabase.from('appointments').select(APPT_SELECT).eq('id', pinId).in('status', DUE_STATUSES).maybeSingle()
      if (row) list.push({ ...sortApptItems(row), soon: true })
    }
    return list
  },

  /**
   * "Tech finished" on the In progress list: ends that tech's running services now (RPC tech_finished_early, migration 059),
   * which opens their time at once, and records it for Reports → Early finishes. Returns minutes saved, or null when nothing was running.
   */
  async techFinishedEarly(appointmentId, techId) {
    const { data, error } = await supabase.rpc('tech_finished_early', { p_appointment: appointmentId, p_tech: techId })
    if (error) throw new Error(/tech_finished_early/.test(error.message) ? 'Run migration 059 in the database first.' : error.message)
    return data?.minutes_early ?? null
  },

  /** A walk-in visit that is already on the calendar gets a customer (picked or created at checkout): the appointment now points at that client. */
  async attachClientToAppointment(id, client) {
    const { data: before } = await supabase.from('appointments').select('client_id, source').eq('id', id).maybeSingle()
    const patch = { client_id: client.id, customer_name: String(client.name ?? '').trim() || 'Walk-in' }
    if (client.phone) patch.customer_phone = client.phone
    if (client.email) patch.customer_email = client.email
    const { error } = await supabase.from('appointments').update(patch).eq('id', id)
    if (error) throw new Error(error.message)
    await supabase.from('appointment_items').update({ guest_name: patch.customer_name }).eq('appointment_id', id).eq('guest_index', 0).not('guest_name', 'is', null)
    if (before?.source === 'online' && before.client_id) await db.referByBooker(client.id, before.client_id)
  },

  /** Rename the person on ONE appointment (a walk-in / "no name" visit). Never touches the shared Walk-In client record. */
  async renameAppointmentCustomer(id, name) {
    const clean = String(name ?? '').trim()
    if (!clean) throw new Error('Type a name first.')
    const { error } = await supabase.from('appointments').update({ customer_name: clean }).eq('id', id)
    if (error) throw new Error(error.message)
    // The first guest's own label (if one was stored) follows the appointment's name
    await supabase.from('appointment_items').update({ guest_name: clean }).eq('appointment_id', id).eq('guest_index', 0).not('guest_name', 'is', null)
  },

  /** "Arrived" on the In progress list: records when the service really started (null = now). Tracking only (migration 060). */
  async setServiceStart(appointmentId, atIso = null) {
    const { error } = await supabase.rpc('set_service_start', { p_appointment: appointmentId, p_at: atIso })
    if (error) throw new Error(/set_service_start/.test(error.message) ? 'Run migration 060 in the database first.' : error.message)
  },

  /** "Arrived" on the In progress list: the customer is waiting since this time (null = now). Tracking only (migration 061). */
  async setServiceArrived(appointmentId, atIso = null) {
    const { error } = await supabase.rpc('set_service_arrived', { p_appointment: appointmentId, p_at: atIso })
    if (error) throw new Error(/set_service_arrived/.test(error.message) ? 'Run migration 061 in the database first.' : error.message)
  },

  /**
   * Checked-out visits whose start was really marked ("Start" button) between two salon dates, with their services' times:
   * the data behind Reports → Service times (owner only in the UI). [] if migration 061 isn't run.
   */
  async getVisitTimes(fromDay, toDay) {
    const { data, error } = await supabase.from('appointments')
      .select('id, customer_name, status, arrived_at, service_started_at, service_ended_at, service_start_marked, service_end_marked, items:appointment_items(tech_id, start_at, end_at, planned_end_at, active)')
      .eq('service_start_marked', true).eq('status', 'completed')
      .gte('service_started_at', salonToUtc(fromDay, 0).toISOString())
      .lt('service_started_at', salonToUtc(addDays(toDay, 1), 0).toISOString())
      .limit(5000)
    if (error) { if (/service_start_marked/.test(error.message)) return []; throw new Error(error.message) }
    return data ?? []
  },

  /** Early finishes between two salon dates (inclusive), newest first. Owner only (RLS); [] if 059 isn't run. */
  async getEarlyFinishes(fromDay, toDay) {
    const { data, error } = await supabase.from('early_finishes').select('*')
      .gte('day', fromDay).lte('day', toDay).order('finished_at', { ascending: false }).limit(5000)
    if (error) { if (/early_finishes/.test(error.message)) return []; throw new Error(error.message) }
    return data ?? []
  },

  async getAppointment(id) {
    const { data, error } = await supabase.from('appointments').select(APPT_SELECT).eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? sortApptItems(data) : null
  },

  /**
   * Upcoming pending/booked appointments (today on) + the hours data to judge them against.
   * Only the future services of each appointment are returned. { appointments, shiftData, techs, today }
   */
  async getHoursCheckData() {
    const today = torontoToday()
    const { data, error } = await supabase
      .from('appointments').select('*, items:appointment_items!inner(*)')
      .in('status', ['pending', 'booked'])
      .eq('items.active', true).gte('items.start_at', salonToUtc(today, 0).toISOString())
      .limit(1000)
    if (error) throw new Error(error.message)
    const appointments = (data ?? []).map(sortApptItems)
    const last = appointments.reduce((m, a) => a.items.reduce((m2, i) => { const d = utcToSalon(i.start_at).date; return d > m2 ? d : m2 }, m), today)
    const [shiftData, techs] = await Promise.all([db.getShiftData(today, last), db.getTechs()])
    return { appointments, shiftData, techs, today }
  },

  /**
   * Bookings whose tech is not on duty at the booked time (hours changed, time off, closed date…).
   * [{ appt, issues }] earliest first — see utils/hoursProblems.mjs.
   */
  async getHoursProblems() {
    const { appointments, shiftData, techs, today } = await db.getHoursCheckData()
    const activeTechIds = new Set(techs.filter(x => x.is_active).map(x => x.id))
    return findHoursProblems({ appointments, shiftData, activeTechIds, today })
  },

  /**
   * Before saving a change to hours / time off / closed dates: which bookings would newly be left
   * with nobody on duty. `change(shiftData)` returns the hours data as it would be after the save.
   * Never throws — a failed check must not block saving — it returns { problems: [], techs: [] }.
   */
  async hoursChangeImpact(change) {
    try {
      const { appointments, shiftData, techs, today } = await db.getHoursCheckData()
      const activeTechIds = new Set(techs.filter(x => x.is_active).map(x => x.id))
      const before = findHoursProblems({ appointments, shiftData, activeTechIds, today })
      const after = findHoursProblems({ appointments, shiftData: change(shiftData), activeTechIds, today })
      return { problems: newlyAffected(before, after), techs }
    } catch {
      return { problems: [], techs: [] }
    }
  },

  /** Online bookings staff haven't opened yet + bookings waiting for approval. */
  async getBookingAlerts() {
    const { data, error } = await supabase
      .from('appointments').select(APPT_SELECT)
      .or(ALERT_FILTER)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw new Error(error.message)
    return (data ?? []).map(sortApptItems)
  },

  async countBookingAlerts() {
    const { count, error } = await supabase
      .from('appointments').select('id', { count: 'exact', head: true })
      .or(ALERT_FILTER)
    if (error) return 0
    return count ?? 0
  },

  async markAppointmentSeen(id) {
    await supabase.from('appointments').update({ seen_by_staff: true }).eq('id', id).eq('seen_by_staff', false)
  },

  /** Front desk called the client about their change request. */
  async markChangeRequestHandled(id) {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('appointments').update({
      change_request_handled_at: new Date().toISOString(),
      change_request_handled_by: user?.id ?? null,
      seen_by_staff: true,
    }).eq('id', id)
    if (error) throw new Error(error.message)
  },

  /**
   * Create an appointment with its items.
   * Throws an Error with code 'OVERLAP' if a tech is already booked
   * (retry with allowOverlap: true to book anyway).
   */
  async createAppointment(appt, items, { allowOverlap = false } = {}) {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: row, error } = await supabase
      .from('appointments')
      .insert({ ...appt, created_by: user?.id ?? null, seen_by_staff: true })
      .select().single()
    if (error) throw new Error(error.message)
    try {
      await insertApptItems(row.id, items, allowOverlap)
    } catch (err) {
      await supabase.from('appointments').delete().eq('id', row.id)
      throw err
    }
    return row
  },

  async updateAppointment(id, appt, items, { allowOverlap = false } = {}) {
    const oldDate = items ? await apptSalonDate(id).catch(() => null) : null
    if (items) await replaceApptItems(id, items, allowOverlap)
    if (items) kickWaitlist([oldDate])
    if (appt && Object.keys(appt).length) {
      const { data: before } = appt.client_id ? await supabase.from('appointments').select('client_id, source').eq('id', id).maybeSingle() : { data: null }
      const { error } = await supabase.from('appointments').update(appt).eq('id', id)
      if (error) throw new Error(error.message)
      if (before?.source === 'online' && before.client_id && before.client_id !== appt.client_id) await db.referByBooker(appt.client_id, before.client_id)
    }
  },

  /** Move/reschedule: items = full new item list (same shape as create). */
  async moveAppointment(id, items, { allowOverlap = false } = {}) {
    const oldDate = await apptSalonDate(id).catch(() => null)
    await replaceApptItems(id, items, allowOverlap)
    kickWaitlist([oldDate])
  },

  /**
   * After a staff member moves an appointment on the Calendar and chooses to
   * tell the client: sends the email server-side (api/_lib/staffNotify.mjs —
   * needs the service role key, so it can't happen directly from here). A
   * no-op server-side if client emails are off or the booking has no email on
   * file; either way this never throws for that, only for an actual failure.
   */
  async notifyClientReschedule(appointmentId) {
    return db.notifyClientOf('reschedule', appointmentId)
  },

  /** Staff-triggered client email: action = 'reschedule' | 'approve' | 'cancel' | 'decline' (api/notify). */
  /** Clients → Email clients (owner only, api/_lib/clientMail.mjs). */
  async clientMail(action, payload = {}) {
    const { data: { session } } = await supabase.auth.getSession()
    let res
    try {
      res = await fetch('/api/client-mail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({ action, ...payload }),
      })
    } catch {
      throw new Error('Could not reach the server. Check your connection and try again.')
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
    return data
  },

  /** Ids of clients with an online account (migration 041; empty Set before it's run). */
  async getClientIdsWithAccounts() {
    const { data, error } = await supabase.rpc('clients_with_accounts')
    if (error) return null
    return new Set((data ?? []).map(r => (typeof r === 'string' ? r : r.clients_with_accounts ?? r.client_id)))
  },

  /** Past sends from Clients → Email clients (owner only). null if migration 041 isn't run. */
  async getEmailCampaigns() {
    const { data, error } = await supabase.from('email_campaigns').select('*').order('created_at', { ascending: false }).limit(50)
    if (error) return null
    return data ?? []
  },

  async notifyClientOf(action, appointmentId) {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ action, appointmentId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Could not send the email.')
    return data
  },

  /**
   * Admin → Branding "Get my website's look" (api/site-look, owner only).
   * action 'scan' {url} → { colors, fonts, logos, siteName, description }
   * action 'image' {url} → { type, data (base64) } — a logo from the site, to re-upload
   */
  async siteLook(action, url) {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/api/site-look', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ action, url }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Couldn\'t read that website.')
    return data
  },

  /** Split Booking (migration 065): move one guest (guest_index >= 1) of a group booking into a
   * booking of their own, so they check out on their own slip. Returns the new appointment id. */
  async splitBookingGuest(apptId, guestIndex, { clientId = null, name = '', phone = '', email = '' } = {}) {
    const { data: orig } = await supabase.from('appointments').select('client_id, source').eq('id', apptId).maybeSingle()
    const { data, error } = await supabase.rpc('split_appointment_guest', {
      p_appt: apptId, p_guest: guestIndex, p_client: clientId, p_name: name || null, p_phone: phone || null, p_email: email || null,
    })
    if (error) {
      if (/split_appointment_guest/.test(error.message) && /function|schema cache/i.test(error.message)) throw new Error('Run migration 065 first (Split Booking).')
      throw new Error(error.message)
    }
    // A guest of an online booking split off to their own profile: the booker referred them
    if (orig?.source === 'online' && orig.client_id && clientId && clientId !== orig.client_id) await db.referByBooker(clientId, orig.client_id)
    return data
  },

  /** Fill in a TBD price on one booked service and keep the appointment total in step. */
  async setAppointmentItemPrice(apptId, itemId, price) {
    const { error } = await supabase.from('appointment_items').update({ price }).eq('id', itemId)
    if (error) throw new Error(error.message)
    const { data, error: e2 } = await supabase.from('appointment_items').select('price').eq('appointment_id', apptId).eq('active', true)
    if (e2) throw new Error(e2.message)
    const total = (data ?? []).reduce((s, r) => s + (Number(r.price) || 0), 0)
    const { error: e3 } = await supabase.from('appointments').update({ total_price: total }).eq('id', apptId)
    if (e3) throw new Error(e3.message)
  },

  async setAppointmentStatus(id, status, extra = {}) {
    const patch = { status, ...extra }
    if (status === 'cancelled') patch.cancelled_at = new Date().toISOString()
    if (status === 'booked' && extra.approve) {
      const { data: { user } } = await supabase.auth.getUser()
      delete patch.approve
      patch.approved_by = user?.id ?? null
      patch.approved_at = new Date().toISOString()
    }
    const { error } = await supabase.from('appointments').update(patch).eq('id', id)
    if (error) {
      // Re-activating a cancelled appointment can collide with a newer booking
      if (error.code === '23P01') throw overlapError()
      throw new Error(error.message)
    }
    // A cancelled / no-show booking frees its time: tell the waitlist
    if (status === 'cancelled' || status === 'no_show') apptSalonDate(id).then(d => kickWaitlist([d])).catch(() => {})
  },

  // ── Waitlist (staff) ──
  /** Everyone waiting (and recently booked), newest first. Front desk only (RLS). */
  async getWaitlist() {
    const { data, error } = await supabase.from('waitlist_entries').select('*').in('status', ['waiting', 'booked']).order('created_at', { ascending: false }).limit(200)
    if (error) return { migrated: !/waitlist_entries/.test(error.message ?? ''), list: [] }
    return { migrated: true, list: data ?? [] }
  },
  recheckWaitlist,
  /** Lets the daily automatic rebook emails happen (api/notify rebook-tick); the server decides if anything is due. At most every 30 minutes per browser. */
  rebookTick() {
    try {
      const last = Number(localStorage.getItem('rebook_tick') || 0)
      if (Date.now() - last < 30 * 60000) return
      localStorage.setItem('rebook_tick', String(Date.now()))
    } catch { /* storage blocked: just go on */ }
    waitlistPost('rebook-tick').catch(() => {})
  },
  /** action 'waitlist-add' | 'waitlist-remove' | 'waitlist-kick' | 'waitlist-recheck' (api/notify, front desk). */
  waitlistStaff: waitlistPost,

  async completeAppointment(id, slipId) {
    // Checkout is the finish time for anyone still "running" (migration 059): their time opens up now. Best effort: never blocks the sale.
    try { await supabase.rpc('appointment_checked_out', { p_appointment: id }) } catch { /* 059 not run yet */ }
    const { error } = await supabase.from('appointments')
      .update({ status: 'completed', slip_id: slipId }).eq('id', id)
    if (error) throw new Error(error.message)
    // An online promo reserved by this booking is used up now (migration 068; best effort, never blocks the sale)
    try { await supabase.rpc('redeem_promo', { p_slip_id: slipId, p_appointment_id: id }) } catch { /* 068 not run yet */ }
  },

  /** Online promos this client may use at the front desk (the owner ticked "allow the front desk to redeem it"). */
  async getFrontDeskPromos(clientId) {
    const { data, error } = await supabase.rpc('front_desk_promos', { p_client_id: clientId })
    if (error) return []
    return data ?? []
  },
  async redeemPromo({ slipId, codeId }) {
    const { data, error } = await supabase.rpc('redeem_promo', { p_slip_id: slipId, p_code_id: codeId })
    if (error) throw new Error(error.message)
    return !!data
  },

  async getClientById(id) {
    const { data } = await supabase.from('clients').select('*').eq('id', id).maybeSingle()
    return data ?? null
  },

  /** A client's appointments (upcoming first, then the most recent), each with its items. */
  async getClientAppointments(clientId, limit = 8) {
    const { data, error } = await supabase.from('appointments').select(APPT_SELECT)
      .eq('client_id', clientId).order('created_at', { ascending: false }).limit(40)
    if (error) throw new Error(error.message)
    const startOf = a => Date.parse(a.items?.[0]?.start_at) || 0
    const list = (data ?? []).map(sortApptItems).filter(a => a.items.length > 0)
    const now = Date.now()
    const upcoming = list.filter(a => startOf(a) >= now && !['cancelled', 'no_show', 'completed'].includes(a.status)).sort((x, y) => startOf(x) - startOf(y))
    const past = list.filter(a => !upcoming.includes(a)).sort((x, y) => startOf(y) - startOf(x))
    return [...upcoming, ...past].slice(0, limit)
  },

  /** One client's full record (null when not found). */
  async getClient(id) {
    const { data, error } = await supabase.from('clients').select('*').eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  },

  async findClientByPhone(phone) {
    const digits = (phone || '').replace(/\D/g, '').slice(-10)
    if (digits.length < 10) return null
    const all = await db.getClients()
    return all.find(c => (c.phone || '').replace(/\D/g, '').slice(-10) === digits) ?? null
  },

  // ── Booking: blocked time ──────────────────────────────────────────────────
  async saveBlockedTime({ id, techId, startAt, endAt, reason }) {
    const row = { tech_id: techId, start_at: startAt, end_at: endAt, reason: reason || null }
    if (id) {
      const { error } = await supabase.from('blocked_times').update(row).eq('id', id)
      if (error) throw new Error(error.message)
      return
    }
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('blocked_times').insert({ ...row, created_by: user?.id ?? null })
    if (error) throw new Error(error.message)
  },

  async addBlockedTimes(rows) {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('blocked_times').insert(rows.map(r => ({
      tech_id: r.techId, start_at: r.startAt, end_at: r.endAt, reason: r.reason || null, created_by: user?.id ?? null,
    })))
    if (error) throw new Error(error.message)
  },

  async getBlockedTimes(techId, fromIso, toIso) {
    const { data, error } = await supabase.from('blocked_times').select('*')
      .eq('tech_id', techId).lt('start_at', toIso).gt('end_at', fromIso)
    if (error) throw new Error(error.message)
    return data ?? []
  },

  async deleteBlockedTime(id) {
    const { error } = await supabase.from('blocked_times').delete().eq('id', id)
    if (error) throw new Error(error.message)
  },

  // ── Appointment import (migration 033) ─────────────────────────────────────
  /** Every "Appt. ref." already imported. */
  async getImportedRefs() {
    const refs = new Set()
    const PAGE = 1000
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('appointments').select('import_refs')
        .not('import_refs', 'is', null).range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      for (const r of data ?? []) for (const x of r.import_refs ?? []) refs.add(x)
      if (!data || data.length < PAGE) break
    }
    return refs
  },

  /** Insert one tech / service / client and return it — throws on error (import needs to know). */
  async importInsert(table, row) {
    if (!['nail_techs', 'service_catalog', 'clients'].includes(table)) throw new Error('Not allowed')
    const { data, error } = await supabase.from(table).insert(row).select().single()
    if (error) throw new Error(error.message)
    return data
  },

  /** Add tech ↔ service pairs, ignoring ones that already exist. */
  async addTechServicePairs(pairs) {
    for (let i = 0; i < pairs.length; i += 500) {
      const { error } = await supabase.from('tech_services')
        .upsert(pairs.slice(i, i + 500), { onConflict: 'tech_id,service_id', ignoreDuplicates: true })
      if (error) throw new Error(error.message)
    }
  },

  /** Owner switch "All techs do all services" (migration 064). On = save the
   * switch and link every active tech to every active service; the DB then links
   * new techs/services automatically. Off = only the switch; pairs are kept. */
  async setAllTechsAllServices(on) {
    if (!on) return this.updateSettings({ all_techs_all_services: 'false' })
    const { error } = await supabase.rpc('apply_all_techs_all_services')
    if (error) {
      if (/function|schema cache/i.test(error.message)) throw new Error('Run migration 064 first (Supabase SQL editor).')
      throw new Error(error.message)
    }
  },

  /** Things to check after an import: { techs: [...], services: [...], shifts: [...], booking: [...] } */
  async getSetupReview() {
    const { data, error } = await supabase.from('setup_review').select('area, items')
    if (error) return {} // table missing (migration 033 not run) or not owner
    return Object.fromEntries((data ?? []).filter(r => (r.items ?? []).length).map(r => [r.area, r.items]))
  },

  /** Add notes for an area (kept with any not yet checked). */
  async addSetupReview(area, items) {
    if (!items.length) return
    const { data } = await supabase.from('setup_review').select('items').eq('area', area).maybeSingle()
    const merged = [...new Set([...(data?.items ?? []), ...items])]
    const { error } = await supabase.from('setup_review').upsert({ area, items: merged, created_at: new Date().toISOString() }, { onConflict: 'area' })
    if (error) throw new Error(error.message)
  },

  async clearSetupReview(area) {
    const { error } = await supabase.from('setup_review').delete().eq('area', area)
    if (error) throw new Error(error.message)
  },

  // ── Settings ───────────────────────────────────────────────────────────────
  async getSettings() {
    const { data } = await supabase.from('app_settings').select('*')
    if (!data) return {}
    const obj = {}
    data.forEach(({ key, value }) => {
      if (value === 'null') {
        obj[key] = null
      } else {
        const num = Number(value)
        obj[key] = (value !== '' && !isNaN(num)) ? num : value
      }
    })
    return obj
  },

  async updateSettings(settings) {
    const rows = Object.entries(settings).map(([key, value]) => ({
      key,
      value: value === null || value === undefined ? 'null' : String(value),
    }))
    const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' })
    if (error) throw new Error(error.message)
  },

  // ── Slips ──────────────────────────────────────────────────────────────────
  async getSlips() {
    const { data } = await supabase
      .from('slips')
      .select(SLIP_SELECT)
      .order('created_at', { ascending: false })
    return (data ?? []).map(normalizeSlip)
  },

  async getSlipsByDate(date) {
    const { data } = await supabase
      .from('slips')
      .select(SLIP_SELECT)
      .eq('date', date)
      .order('created_at', { ascending: false })
    return (data ?? []).map(normalizeSlip)
  },

  async getSlipsByRange(from, to) {
    const { data } = await supabase
      .from('slips')
      .select(SLIP_SELECT)
      .gte('date', from)
      .lte('date', to)
      .order('date', { ascending: false })
    return (data ?? []).map(normalizeSlip)
  },

  async getSlipsByClientAndDate(clientId, date) {
    const { data } = await supabase
      .from('slips')
      .select(SLIP_SELECT)
      .eq('client_id', clientId)
      .eq('date', date)
      .eq('is_voided', false)
    return (data ?? []).map(normalizeSlip)
  },

  async getSlip(id) {
    const { data } = await supabase
      .from('slips')
      .select(SLIP_SELECT)
      .eq('id', id)
      .maybeSingle()
    return normalizeSlip(data)
  },

  async addSlip({ line_items, tips, gift_card_sales, clientId, clientName, ...rest }) {
    let { data: slip, error } = await supabase
      .from('slips')
      .insert({ ...rest, client_id: clientId ?? null, client_name: clientName ?? null })
      .select()
      .single()
    // "Collected by" needs migration 056: if it hasn't been run, still save the sale without it
    if (error && /commission_basis/.test(error.message ?? '')) {
      // migration 067 not run yet: save without it (old rule)
      const plain = { ...rest }
      delete plain.commission_basis
      ;({ data: slip, error } = await supabase.from('slips').insert({ ...plain, client_id: clientId ?? null, client_name: clientName ?? null }).select().single())
    }
    if (error && /collected_by/.test(error.message ?? '')) {
      const plain = { ...rest }
      delete plain.collected_by_tech_id
      delete plain.collected_by_name
      ;({ data: slip, error } = await supabase.from('slips').insert({ ...plain, client_id: clientId ?? null, client_name: clientName ?? null }).select().single())
    }
    if (error || !slip) throw new Error(error?.message ?? 'Slip insert failed')

    // The slip row is useless without its services/tips (payroll and daily close
    // read them), so a failed child insert removes the slip and reports the error.
    const failed = async err => {
      await supabase.from('slips').delete().eq('id', slip.id)
      throw new Error(`Slip not saved: ${err.message}`)
    }

    if (line_items?.length > 0) {
      const { error: liErr } = await supabase.from('slip_line_items').insert(
        line_items.map((li, i) => ({
          slip_id:            slip.id,
          tech_id:            li.techId,
          tech_name:          li.techName,
          tech_commission_pct: li.techCommissionPct,
          service_id:         li.serviceId,
          service_name:       li.serviceName,
          service_category:   li.serviceCategory,
          price:              li.price,
          commission_base:    li.commission_base,
          commission_amount:  li.commission_amount,
          // Client asked for this tech (walk-in checkout). Only sent when used, so saving
          // still works before migration 205 adds the column.
          ...(line_items.some(x => x.techRequested) ? { tech_requested: !!li.techRequested } : {}),
          sort_order:         i,
        }))
      )
      if (liErr) await failed(liErr)
    }

    if (tips?.length > 0) {
      const { error: tipErr } = await supabase.from('slip_tips').insert(
        tips.map(t => ({
          slip_id:  slip.id,
          tech_id:  t.techId,
          tech_name: t.techName,
          cash_tip: t.cash_tip,
          card_tip: t.card_tip,
        }))
      )
      if (tipErr) await failed(tipErr)
    }

    if (gift_card_sales?.length > 0) {
      // Gift card system on (migration 074): the DATABASE makes the number; the typed/random code from the old slip form is ignored.
      // Off (or 074 not run): the old behaviour, so existing salons keep working.
      let sold = null
      try {
        sold = []
        for (const g of gift_card_sales) {
          const r = await db._giftRpc('gift_card_issue', { p_amount: g.amount, p_buyer_name: g.buyer_name ?? null, p_buyer_phone: g.buyer_phone ?? null, p_slip: slip.id, p_sold_by: g.sold_by ?? null })
          if (r.missing) { sold = null; break }
          sold.push({ code: r.data, amount: g.amount })
        }
      } catch (e) {
        if (/turned off/i.test(e.message)) sold = null
        else return failed(e)
      }
      if (sold) {
        const { error: gsErr } = await supabase.from('slip_gift_card_sales').insert(sold.map(g => ({ slip_id: slip.id, code: g.code, amount: g.amount })))
        if (gsErr) return failed(gsErr)
      } else {
        await supabase.from('slip_gift_card_sales').insert(gift_card_sales.map(g => ({ slip_id: slip.id, code: g.code, amount: g.amount })))
        await supabase.from('gift_cards').insert(gift_card_sales.map(g => ({ code: g.code, original_amount: g.amount, remaining_balance: g.amount, issued_slip_id: slip.id })))
      }
    }

    return db.getSlip(slip.id)
  },

  async updateSlipDate(id, date) {
    await supabase.from('slips').update({ date }).eq('id', id)
  },

  async updateSlip(id, { line_items, tips, gift_card_sales, clientId, clientName, ...rest }) {
    await supabase.from('slips').update({
      ...rest,
      ...(clientId   !== undefined && { client_id:   clientId }),
      ...(clientName !== undefined && { client_name: clientName }),
    }).eq('id', id)

    // Only replace line_items/tips when they are explicitly passed
    if (line_items !== undefined) {
      await supabase.from('slip_line_items').delete().eq('slip_id', id)
      if (line_items.length > 0) {
        await supabase.from('slip_line_items').insert(
          line_items.map((li, i) => ({
            slip_id:            id,
            tech_id:            li.techId,
            tech_name:          li.techName,
            tech_commission_pct: li.techCommissionPct,
            service_id:         li.serviceId,
            service_name:       li.serviceName,
            service_category:   li.serviceCategory,
            price:              li.price,
            commission_base:    li.commission_base,
            commission_amount:  li.commission_amount,
            ...(line_items.some(x => x.techRequested) ? { tech_requested: !!li.techRequested } : {}),
            sort_order:         i,
          }))
        )
      }
    }

    if (tips !== undefined) {
      await supabase.from('slip_tips').delete().eq('slip_id', id)
      if (tips.length > 0) {
        await supabase.from('slip_tips').insert(
          tips.map(t => ({
            slip_id:  id,
            tech_id:  t.techId,
            tech_name: t.techName,
            cash_tip: t.cash_tip,
            card_tip: t.card_tip,
          }))
        )
      }
    }
  },

  async deleteSlips(ids) {
    if (!ids?.length) return
    await supabase.from('slips').delete().in('id', ids)
  },

  async logSlipEdit({ slipId, slipDate, clientName, changedBy, changedByName }) {
    await supabase.from('slip_edit_log').insert({
      slip_id:         slipId,
      slip_date:       slipDate,
      client_name:     clientName || null,
      changed_by:      changedBy,
      changed_by_name: changedByName || null,
    })
  },

  async getEditLog(limit = 100) {
    const { data } = await supabase
      .from('slip_edit_log')
      .select('*')
      .order('changed_at', { ascending: false })
      .limit(limit)
    return data ?? []
  },

  async voidSlip(id, reason) {
    const slip = await db.getSlip(id)
    if (!slip || slip.is_voided) return
    await db.reverseGiftCardsForSlip(id) // refuses when the card this sale sold was already used
    await supabase.from('slips').update({ is_voided: true, void_reason: reason || null }).eq('id', id)
    await db.revokeReferralForSlip(id)

    // Reverse loyalty credits earned — remove from client
    if ((slip.loyalty_credits_earned || 0) > 0 && slip.clientId) {
      const { data: earner } = await supabase.from('clients').select('referral_credits').eq('id', slip.clientId).maybeSingle()
      if (earner) {
        await supabase.from('clients').update({ referral_credits: Math.max(0, (earner.referral_credits || 0) - slip.loyalty_credits_earned) }).eq('id', slip.clientId)
      }
    }

    // Reverse loyalty redemption — return credits to client
    if ((slip.referral_credits_used || 0) > 0 && slip.clientId) {
      const { data: client } = await supabase.from('clients').select('referral_credits').eq('id', slip.clientId).maybeSingle()
      if (client) {
        await supabase.from('clients').update({ referral_credits: (client.referral_credits || 0) + slip.referral_credits_used }).eq('id', slip.clientId)
      }
    }
  },

  // ── Daily Closes ───────────────────────────────────────────────────────────
  async getClose(date) {
    const { data, error } = await supabase
      .from('daily_closes')
      .select('*')
      .eq('date', date)
      .order('closed_at', { ascending: false })
      .limit(1)
    if (error) console.error('getClose error:', error.message)
    return data?.[0] ?? null
  },

  /** Raw data behind the "days not closed" badge / list / calendar dots (utils/closeStatus.mjs). */
  async getCloseStatusData(from, to) {
    const slipDates = new Set()
    const PAGE = 1000
    for (let start = 0; ; start += PAGE) {
      const { data, error } = await supabase.from('slips').select('date, is_voided')
        .gte('date', from).lte('date', to).order('date').range(start, start + PAGE - 1)
      if (error) throw new Error(error.message)
      for (const r of data ?? []) if (!r.is_voided) slipDates.add(r.date)
      if (!data || data.length < PAGE) break
    }
    const { data: closes, error } = await supabase.from('daily_closes').select('*').gte('date', from).lte('date', to)
    if (error) throw new Error(error.message)
    return { slipDates: [...slipDates], closes: closes ?? [] }
  },

  async getAllCloses() {
    const { data } = await supabase
      .from('daily_closes')
      .select('*')
      .order('date', { ascending: false })
    return data ?? []
  },

  async upsertClose(payload) {
    const { data: existing } = await supabase
      .from('daily_closes')
      .select('id')
      .eq('date', payload.date)
      .limit(1)
    const write = p => existing?.[0]
      ? supabase.from('daily_closes').update(p).eq('id', existing[0].id)
      : supabase.from('daily_closes').insert(p)
    let { error } = await write(payload)
    if (error && /cash_expense_lines|cash_counted|cash_mode|etransfer_checked/.test(error.message)) {
      // migration 075 not run yet: save without the new columns
      const { cash_expense_lines, cash_counted, cash_mode, etransfer_checked, ...rest } = payload // eslint-disable-line no-unused-vars
      ;({ error } = await write(rest))
    }
    if (error) throw new Error(error.message)
  },

  // ── Payroll ────────────────────────────────────────────────────────────────
  async getPayrollRun(weekStart) {
    const { data } = await supabase
      .from('payroll_runs')
      .select('*, line_items:payroll_line_items(*)')
      .eq('week_start', weekStart)
      .maybeSingle()
    return normalizePayrollRun(data)
  },

  async generatePayroll(weekStart, weekEnd, generatedBy) {
    const slips = await db.getSlipsByRange(weekStart, weekEnd)
    const activeSlips = slips.filter(s => !s.is_voided)

    const byTech = {}
    activeSlips.forEach(slip => {
      slip.line_items?.forEach(li => {
        if (!byTech[li.techId]) {
          byTech[li.techId] = {
            techId: li.techId, techName: li.techName,
            revenue: 0, commission: 0, cash_tips: 0, card_tips: 0,
            slipIds: new Set(),
          }
        }
        byTech[li.techId].revenue    += li.commission_base || li.price || 0
        byTech[li.techId].commission += li.commission_amount || 0
        byTech[li.techId].slipIds.add(slip.id)
      })
      slip.tips?.forEach(tip => {
        if (!byTech[tip.techId]) {
          byTech[tip.techId] = {
            techId: tip.techId, techName: tip.techName,
            revenue: 0, commission: 0, cash_tips: 0, card_tips: 0,
            slipIds: new Set(),
          }
        }
        byTech[tip.techId].cash_tips += tip.cash_tip || 0
        byTech[tip.techId].card_tips += tip.card_tip || 0
      })
    })

    // Delete any existing run for this week (cascade deletes line items)
    await supabase.from('payroll_runs').delete().eq('week_start', weekStart)

    const { data: run } = await supabase
      .from('payroll_runs')
      .insert({ week_start: weekStart, week_end: weekEnd, generated_by: generatedBy })
      .select()
      .single()

    const lineItems = Object.values(byTech).map(t => ({
      payroll_run_id:   run.id,
      tech_id:          t.techId,
      tech_name:        t.techName,
      total_revenue:    parseFloat(t.revenue.toFixed(2)),
      total_commission: parseFloat(t.commission.toFixed(2)),
      total_tips_cash:  parseFloat(t.cash_tips.toFixed(2)),
      total_tips_card:  parseFloat(t.card_tips.toFixed(2)),
      total_payout:     parseFloat((t.commission + t.cash_tips + t.card_tips).toFixed(2)),
      slip_count:       t.slipIds.size,
    }))

    if (lineItems.length > 0) {
      await supabase.from('payroll_line_items').insert(lineItems)
    }

    return db.getPayrollRun(weekStart)
  },

  // ── Gift Cards ─────────────────────────────────────────────────────────────
  /** Call a gift card function (migration 074). { missing: true } when 074 has not been run; other errors throw. */
  async _giftRpc(fn, args) {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) {
      if (/find the function|schema cache/i.test(error.message)) return { missing: true }
      throw new Error(error.message)
    }
    return { data }
  },

  /** The number typed at the till: { found, invalid, code, status, remaining_balance, original_amount, buyer_name }. Wrong numbers count toward a one-minute lock. */
  async checkGiftCard(code) {
    const r = await db._giftRpc('gift_card_lookup', { p_code: String(code ?? '') })
    if (r.missing) { // 074 not run: the old direct lookup
      const { data } = await supabase.from('gift_cards').select('*').eq('code', String(code ?? '').trim()).maybeSingle()
      return data ? { found: true, code: data.code, status: Number(data.remaining_balance) > 0 ? 'sold' : 'redeemed', remaining_balance: Number(data.remaining_balance), original_amount: Number(data.original_amount) } : { found: false }
    }
    const d = r.data ?? {}
    return d.found ? { found: true, code: d.code, status: d.status, remaining_balance: Number(d.remaining), original_amount: Number(d.original), buyer_name: d.buyer_name ?? '' } : { found: false, invalid: !!d.invalid }
  },

  async lookupGiftCard(code) {
    const c = await db.checkGiftCard(code)
    return c.found ? c : null
  },

  async redeemGiftCard(code, amount, slipId = null) {
    const r = await db._giftRpc('gift_card_redeem', { p_code: String(code), p_amount: amount, p_slip: slipId })
    if (!r.missing) return
    const { data: card } = await supabase
      .from('gift_cards').select('remaining_balance').eq('code', code).maybeSingle()
    if (!card) throw new Error('Gift card not found')
    const newBal = parseFloat((card.remaining_balance - amount).toFixed(2))
    const { error } = await supabase
      .from('gift_cards').update({ remaining_balance: Math.max(0, newBal) }).eq('code', code)
    if (error) throw new Error(error.message)
  },

  /** A sale is being undone / voided: cancel the card it sold (refuses when already used) and give back what it took off other cards. */
  async reverseGiftCardsForSlip(slipId) {
    const v = await db._giftRpc('gift_card_void_for_slip', { p_slip: slipId })
    if (v.missing) return false
    await db._giftRpc('gift_card_restore_for_slip', { p_slip: slipId })
    return true
  },

  /** The Gift cards tab (owner + manager): every card, newest first. */
  async getGiftCards() {
    const { data, error } = await supabase.from('gift_cards').select('*').order('created_at', { ascending: false }).limit(2000)
    if (error) throw new Error(error.message)
    return data ?? []
  },
  async getGiftCardEvents(cardId) {
    const { data, error } = await supabase.from('gift_card_events').select('*').eq('card_id', cardId).order('created_at', { ascending: true })
    if (error) throw new Error(error.message)
    return data ?? []
  },
  /** Owner: refund what is left on a card (it can no longer be used). Returns the amount refunded. */
  async refundGiftCard(cardId, note = '') {
    const r = await db._giftRpc('gift_card_refund', { p_card: cardId, p_note: note })
    if (r.missing) throw new Error('Run migration 074 in the database first.')
    return Number(r.data)
  },
  /** Sum of unspent balances (what the salon still owes) + cards sold, for the tab and the daily close. */
  async giftCardOutstanding() {
    const { data } = await supabase.from('gift_cards').select('remaining_balance, status').in('status', ['sold', 'partial'])
    return Math.round((data ?? []).reduce((s, c) => s + Number(c.remaining_balance || 0), 0) * 100) / 100
  },

  // ── Salon data reset (migration 034): IT arms in SQL, owner approves here ──
  /** The pending reset request for this salon, or null. Owner-visible only. */
  async getPendingReset() {
    const { data } = await supabase
      .from('reset_requests').select('*').eq('status', 'pending')
      .order('requested_at', { ascending: false }).limit(1).maybeSingle()
    return data ?? null
  },

  /** Owner approves: wipes this salon's transactional data. Throws on error. */
  async runApprovedReset() {
    const { data, error } = await supabase.rpc('run_approved_reset')
    if (error) throw new Error(error.message)
    return data
  },

  /** Owner rejects the pending reset request. */
  async rejectReset() {
    const { error } = await supabase.rpc('reject_reset')
    if (error) throw new Error(error.message)
  },
}
