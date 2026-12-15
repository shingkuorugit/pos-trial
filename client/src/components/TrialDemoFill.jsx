import { useState } from 'react'
import { CalendarPlus, Loader2, Check, Lock } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { db } from '../lib/db.js'
import { addDays, isoWeekday, salonToUtc, utcToSalon, shiftsForDate, toMinutes } from '../utils/schedule.mjs'
import { isAddonCategory } from '../utils/serviceOrder.mjs'
import { computeSale, buildSlip } from '../utils/checkoutPay.mjs'
import { demoDays, planTech, makeRng, demoPayment, demoStatus, demoPhone, DEMO_NAMES, DEMO_NOTE, DEMO_CLIENT_NOTE } from '../utils/demoFill.mjs'
import { buildDemoClose, daysToClose } from '../utils/demoClose.mjs'
import { CLOSE_LOOKBACK_DAYS } from '../utils/closeStatus.mjs'

/**
 * TRIAL REPO ONLY (shown by TrialReset, so only in a trial salon). One button fills the calendar with fake
 * bookings for a sales demo: the past month 60-85% (Fri/Sat busier), yesterday 80%, today 50%, tomorrow 80%,
 * the day after 50%, inside each tech's hours and around anything already booked.
 * Past visits are checked out as normal slips (random cash / credit / debit, most with a tip), so payroll,
 * payslips, daily close and reports have real-looking numbers. Visits running right now are "started"
 * (they show in Checkout's In progress), later ones "booked". Clients are 80 made-up people with 555 numbers
 * and no email. Everything is written straight to the database: nothing is emailed.
 * Pressing it again only tops days up to their share. Reset trial wipes it all.
 * It also closes the past days it made (a balanced Daily close for each: every count equals the POS, no
 * differences), so the "days not closed" warnings are clear. The newest past day can be left open on purpose
 * so a demo can close it live. A second button does only that, for a trial that already has demo bookings.
 */
const PAST_DAYS = 30

const r2 = n => Math.round(n * 100) / 100
const hhmm = s => (typeof s === 'number' ? s : toMinutes(s))

// A tech's regular hours may start after the month we fill (e.g. set up today). For the fake past only,
// move each tech's first pattern back by whole rotations so those days have the same hours.
function backdatePatterns(patterns, firstDay) {
  const seen = new Set()
  return [...patterns].sort((a, b) => (a.start_date < b.start_date ? -1 : 1)).map(p => {
    if (seen.has(p.tech_id)) return p
    seen.add(p.tech_id)
    if (p.start_date <= firstDay) return p
    const cycle = 7 * Math.max(1, Number(p.repeat_weeks) || 1)
    let start = p.start_date
    while (start > firstDay) start = addDays(start, -cycle)
    return { ...p, start_date: start }
  })
}

export default function TrialDemoFill() {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [keepOpen, setKeepOpen] = useState(true)   // leave the newest past day open so a demo can close it live
  const [closedNow, setClosedNow] = useState(null)

  // Saves a balanced Daily close for every past day that has sales and no close yet (same maths as the Daily close page)
  async function closePastDays() {
    const today = utcToSalon(new Date()).date
    const from = addDays(today, -CLOSE_LOOKBACK_DAYS)
    const [{ data: { user } }, settings, status] = await Promise.all([
      supabase.auth.getUser(), db.getSettings(), db.getCloseStatusData(from, addDays(today, -1)),
    ])
    const days = daysToClose({ slipDates: status.slipDates, closedDates: status.closes.map(c => c.date), today, from, keepLatest: keepOpen })
    for (const [i, date] of days.entries()) {
      setProgress(`Closing ${date} (${i + 1} of ${days.length})…`)
      const slips = await db.getSlipsByDate(date)
      await db.upsertClose(buildDemoClose({
        date, slips, tillFloat: Number(settings.till_float ?? 150), mode: settings.close_cash_mode,
        userId: user?.id ?? null, closedAt: salonToUtc(date, 21 * 60 + 15).toISOString(),
      }))
    }
    window.dispatchEvent(new Event('daily-close-changed')) // refresh the red badge / calendar dots
    return days.length
  }

  async function runClose() {
    setBusy(true); setError(''); setClosedNow(null); setConfirming(false)
    try { setClosedNow(await closePastDays()) } catch (err) { setError(err.message || String(err)) }
    setBusy(false); setProgress('')
  }

  async function run() {
    setBusy(true); setError(''); setResult(null); setConfirming(false)
    try {
      const rng = makeRng(Date.now())
      const now = utcToSalon(new Date())
      const today = now.date
      const days = demoDays(rng, PAST_DAYS, off => isoWeekday(addDays(today, off)))
        .map(d => ({ ...d, date: addDays(today, d.offset) }))
      const first = days[0].date
      const last = days[days.length - 1].date

      setProgress('Reading techs, services and hours…')
      const [{ data: { user } }, techsAll, servicesAll, categories, techServices, settings, shiftData] = await Promise.all([
        supabase.auth.getUser(), db.getTechs(), db.getServices(), db.getServiceCategories(), db.getTechServices(), db.getSettings(),
        db.getShiftData(first, last),
      ])
      const techs = techsAll.filter(t => t.is_active)
      const addonCats = new Set(categories.filter(c => c.is_addon).map(c => c.name))
      const services = servicesAll.filter(s => s.is_active && Number(s.price) > 0
        && !(addonCats.has(s.category) || (!categories.some(c => c.name === s.category) && isAddonCategory(s.category))))
      if (!techs.length) throw new Error('Add at least one active tech first.')
      if (!services.length) throw new Error('Add some services with a price first (add-ons and custom-price services are skipped).')
      const canDo = new Map(techs.map(t => [t.id, new Set()]))
      for (const r of techServices) canDo.get(r.tech_id)?.add(r.service_id)
      const servicesFor = id => services.filter(s => canDo.get(id)?.has(s.id))
        .map(s => ({ id: s.id, name: s.name, price: Number(s.price), duration: Number(s.duration_min) || 30 }))
      if (!techs.some(t => servicesFor(t.id).length)) throw new Error('No tech is set up to do any service. Turn on "All techs do all services" or tick services on each tech.')
      const hours = { ...shiftData, patterns: backdatePatterns(shiftData.patterns, first) }

      // What is already on the calendar (kept; the demo books around it)
      const fromIso = salonToUtc(first, 0).toISOString()
      const toIso = salonToUtc(addDays(last, 1), 0).toISOString()
      const [items, blocks] = await Promise.all([
        supabase.from('appointment_items').select('tech_id, start_at, end_at, appointment:appointments(status)')
          .eq('active', true).lt('start_at', toIso).gt('end_at', fromIso),
        supabase.from('blocked_times').select('tech_id, start_at, end_at').lt('start_at', toIso).gt('end_at', fromIso),
      ])
      if (items.error) throw new Error(items.error.message)
      const busyMap = new Map()
      const addBusy = r => {
        const s = utcToSalon(r.start_at); const e = utcToSalon(r.end_at)
        const key = `${r.tech_id}|${s.date}`
        if (!busyMap.has(key)) busyMap.set(key, [])
        busyMap.get(key).push({ start: s.minutes, end: e.date === s.date ? e.minutes : 1440 })
      }
      for (const r of items.data ?? []) if (!['cancelled', 'no_show'].includes(r.appointment?.status)) addBusy(r)
      for (const r of blocks.data ?? []) addBusy(r)

      // Fake clients (reused if the button was pressed before)
      setProgress('Adding demo clients…')
      const { data: existing } = await supabase.from('clients').select('id, name, phone').eq('notes', DEMO_CLIENT_NOTE)
      const clients = [...(existing ?? [])]
      const have = new Set(clients.map(c => c.name))
      for (const [i, name] of DEMO_NAMES.entries()) {
        if (have.has(name)) continue
        const c = await db.addClient({ name, phone: demoPhone(i), notes: DEMO_CLIENT_NOTE })
        if (c) clients.push(c)
      }
      if (!clients.length) throw new Error('Could not add the demo clients.')

      const taxRate = Number(settings.tax_rate) || 0
      const visits = new Map() // client id -> dates of completed visits
      const counts = { bookings: 0, sales: 0, revenue: 0, failedDays: [] }

      for (const [di, day] of days.entries()) {
        setProgress(`Filling ${day.date} (${di + 1} of ${days.length})…`)
        const appts = []; const apptItems = []; const slips = []; const lines = []; const tips = []
        for (const tech of techs) {
          const shifts = shiftsForDate(hours, tech.id, day.date).shifts.map(s => ({ start: hhmm(s.start), end: hhmm(s.end) }))
          const plan = planTech({ shifts, busy: busyMap.get(`${tech.id}|${day.date}`) ?? [], services: servicesFor(tech.id), fill: day.fill, rng })
          for (const b of plan) {
            const svc = services.find(s => s.id === b.serviceId)
            const client = clients[Math.floor(rng() * clients.length)]
            const status = demoStatus({ date: day.date, start: b.start, end: b.end }, today, now.minutes)
            const apptId = crypto.randomUUID()
            let slipId = null
            if (status === 'completed') {
              slipId = crypto.randomUUID()
              const { method, tip } = demoPayment(rng, b.price)
              const base = computeSale({ subtotal: b.price, taxRate, settings, pays: [{ method, base: 0, tip: 0 }] })
              const pays = [{ method, base: base.billDue, tip }]
              const sale = computeSale({ subtotal: b.price, taxRate, settings, pays })
              const cart = { lines: [{ techId: tech.id, serviceId: svc.id, price: b.price }], client: { id: client.id, name: client.name } }
              const built = buildSlip({
                cart, techs, services, sale, taxRate, userId: user?.id ?? null, date: day.date,
                tipByTech: method === 'cash' ? {} : (tip ? { [tech.id]: tip } : {}),
                cashTipByTech: method === 'cash' && tip ? { [tech.id]: tip } : {},
              })
              const { line_items, tips: slipTips, clientId, clientName, ...row } = built
              delete row.gift_card_sales
              slips.push({ ...row, id: slipId, client_id: clientId, client_name: clientName })
              line_items.forEach((li, i) => lines.push({
                slip_id: slipId, tech_id: li.techId, tech_name: li.techName, tech_commission_pct: li.techCommissionPct,
                service_id: li.serviceId, service_name: li.serviceName, service_category: li.serviceCategory, price: li.price,
                commission_base: li.commission_base, commission_amount: li.commission_amount, sort_order: i,
              }))
              slipTips.forEach(t => tips.push({ slip_id: slipId, tech_id: t.techId, tech_name: t.techName, cash_tip: t.cash_tip, card_tip: t.card_tip }))
              counts.sales++; counts.revenue = r2(counts.revenue + sale.total)
              if (!visits.has(client.id)) visits.set(client.id, new Set())
              visits.get(client.id).add(day.date)
            }
            const r = rng()
            appts.push({
              id: apptId, client_id: client.id, customer_name: client.name, customer_phone: client.phone ?? '', customer_email: null,
              status, source: r < 0.35 ? 'online' : r < 0.5 && status !== 'booked' ? 'walk_in' : 'staff',
              total_price: b.price, internal_notes: DEMO_NOTE, slip_id: slipId, created_by: user?.id ?? null, seen_by_staff: true,
            })
            apptItems.push({
              appointment_id: apptId, guest_index: 0, service_id: svc.id, service_name: svc.name, tech_id: tech.id, tech_requested: rng() < 0.3,
              start_at: salonToUtc(day.date, b.start).toISOString(), end_at: salonToUtc(day.date, b.end).toISOString(),
              price: b.price, sort_order: 0, active: true, enforce_no_overlap: true,
            })
          }
        }
        if (!appts.length) continue
        // One day at a time; if any part fails, that day's demo rows are removed again
        try {
          if (slips.length) {
            const s1 = await supabase.from('slips').insert(slips); if (s1.error) throw s1.error
            const s2 = await supabase.from('slip_line_items').insert(lines); if (s2.error) throw s2.error
            if (tips.length) { const s3 = await supabase.from('slip_tips').insert(tips); if (s3.error) throw s3.error }
          }
          const a1 = await supabase.from('appointments').insert(appts); if (a1.error) throw a1.error
          const a2 = await supabase.from('appointment_items').insert(apptItems); if (a2.error) throw a2.error
          counts.bookings += appts.length
        } catch (err) {
          await supabase.from('appointments').delete().in('id', appts.map(a => a.id))
          if (slips.length) await supabase.from('slips').delete().in('id', slips.map(s => s.id))
          for (const s of slips) { counts.sales--; counts.revenue = r2(counts.revenue - s.total) }
          for (const s of slips) visits.get(s.client_id)?.delete(day.date)
          counts.failedDays.push(`${day.date}: ${err.code === '23P01' ? 'a tech was already booked at one of the times' : err.message}`)
        }
      }

      // Visit history on each demo client (count, last visit, last 5 dates)
      setProgress('Updating client visits…')
      for (const [id, set] of visits) {
        if (!set.size) continue
        const { data: c } = await supabase.from('clients').select('visit_count, visit_dates').eq('id', id).maybeSingle()
        if (!c) continue
        const dates = [...new Set([...set, ...(c.visit_dates ?? [])])].sort().reverse()
        await supabase.from('clients').update({ visit_count: (c.visit_count || 0) + set.size, last_visit_date: dates[0], visit_dates: dates.slice(0, 5) }).eq('id', id)
      }
      setProgress('Closing the past days…')
      counts.closed = await closePastDays()
      setResult(counts)
    } catch (err) {
      setError(err.message || String(err))
    }
    setBusy(false); setProgress('')
  }

  return (
    <div className="rounded-xl border-2 border-indigo-300 bg-indigo-50 p-5 mb-6 text-sm text-indigo-950">
      <div className="flex items-start gap-2">
        <CalendarPlus size={20} className="text-indigo-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-base">Trial salon: fill with demo bookings</p>
          <p className="mt-1">
            Adds fake bookings for every active tech, inside their hours: the past month (60–85% full, paid, so payslips,
            payroll and reports have numbers), yesterday 80%, today 50%, tomorrow 80% and the day after 50%.
            Uses 80 made-up clients with 555 numbers and no email, so nobody is emailed. Pressing it again only tops days up.
            Reset trial (below) removes it all.
          </p>
          <p className="mt-1 text-indigo-800">First load the salon&apos;s services and tick who does them (or turn on &quot;All techs do all services&quot;).</p>
          <p className="mt-1">
            It also closes the past days it adds (every count matches, no differences), so Daily close shows no &quot;days not closed&quot; warnings.
          </p>
          <label className="mt-2 flex items-center gap-2 font-medium">
            <input type="checkbox" checked={keepOpen} onChange={e => setKeepOpen(e.target.checked)} className="h-4 w-4 accent-indigo-600" />
            Leave the newest past day open (so a demo can close it live)
          </label>
          {result && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-white border border-indigo-200 px-3 py-2 text-indigo-900">
              <Check size={16} className="text-green-600 shrink-0 mt-0.5" />
              <span>
                Added {result.bookings} bookings, {result.sales} of them paid (${result.revenue.toFixed(2)} in sales).
                {result.failedDays.length > 0 && <> Skipped: {result.failedDays.join('; ')}.</>}
                {' '}Closed {result.closed ?? 0} past day{result.closed === 1 ? '' : 's'}.
              </span>
            </p>
          )}
          {closedNow !== null && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-white border border-indigo-200 px-3 py-2 text-indigo-900">
              <Check size={16} className="text-green-600 shrink-0 mt-0.5" />
              <span>{closedNow === 0 ? 'Nothing to close: every past day with sales is already closed.' : `Closed ${closedNow} past day${closedNow === 1 ? '' : 's'}, all balanced.`}</span>
            </p>
          )}
          {error && <p className="mt-3 text-red-700 font-medium">{error}</p>}
          {busy ? (
            <p className="mt-3 flex items-center gap-2 font-medium"><Loader2 size={16} className="animate-spin" /> {progress || 'Working…'}</p>
          ) : !confirming ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setConfirming(true)}
                className="rounded-lg bg-indigo-600 text-white px-4 py-2 font-semibold hover:bg-indigo-700">Fill calendar with demo bookings…</button>
              <button type="button" onClick={runClose}
                className="flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-4 py-2 font-semibold text-indigo-800 hover:bg-indigo-100"><Lock size={15} /> Close all past days</button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="font-medium">This takes about a minute. Keep this page open.</span>
              <button type="button" onClick={run} className="rounded-lg bg-indigo-600 text-white px-4 py-2 font-semibold hover:bg-indigo-700">Fill it</button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-indigo-300 bg-white px-4 py-2 font-medium hover:bg-indigo-100">Cancel</button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
