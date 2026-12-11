// TRIAL REPO ONLY. Fake bookings for sales demos (components/TrialDemoFill.jsx). Pure: no database here. Test: node --test src/utils/demoFill.test.mjs
// Fills each tech's working hours to a target share (e.g. 80%), around whatever is already booked,
// with services the tech can do, packed the way a real day looks (mostly back to back, a few gaps).

/**
 * Which days get filled, relative to today, and how full each one gets: yesterday 80%, today 50%,
 * tomorrow 80%, the day after 50%, and the month before yesterday 60-85% (random per day, Fri/Sat busier)
 * so payslips, payroll and reports have a month of sales to show.
 */
export function demoDays(rng, pastDays = 30, weekdayOf = () => 0) {
  const days = []
  for (let offset = -pastDays; offset <= -2; offset++) {
    const busy = [5, 6].includes(weekdayOf(offset)) ? 0.1 : 0
    days.push({ offset, fill: Math.min(0.9, 0.6 + rng() * 0.2 + busy) })
  }
  return [...days, { offset: -1, fill: 0.8 }, { offset: 0, fill: 0.5 }, { offset: 1, fill: 0.8 }, { offset: 2, fill: 0.5 }]
}

export const DEMO_NOTE = 'Demo booking (trial)'
export const DEMO_CLIENT_NOTE = 'Demo client (trial)'

const FIRST = ['Emma', 'Sofia', 'Olivia', 'Ava', 'Mia', 'Isabella', 'Amelia', 'Harper', 'Evelyn', 'Abigail', 'Emily', 'Ella',
  'Chloe', 'Grace', 'Lily', 'Zoe', 'Hannah', 'Nora', 'Leah', 'Aria', 'Layla', 'Scarlett', 'Victoria', 'Madison', 'Luna', 'Stella',
  'Hazel', 'Aurora', 'Violet', 'Claire', 'Natalie', 'Lucy', 'Sarah', 'Maya', 'Ruby', 'Alice', 'Jasmine', 'Kenzie', 'Linh', 'Priya']
const LAST = ['Tran', 'Lee', 'Nguyen', 'Patel', 'Chen', 'Wong', 'Singh', 'Kim', 'Brown', 'Martin', 'Roy', 'Gagnon', 'Wilson',
  'Taylor', 'Campbell', 'Anderson', 'Clark', 'Lewis', 'Walker', 'Young', 'Hall', 'Allen', 'Scott', 'King', 'Wright', 'Lopez',
  'Hill', 'Green', 'Adams', 'Baker', 'Nelson', 'Carter', 'Mitchell', 'Perez', 'Roberts', 'Turner', 'Phillips', 'Evans', 'Morgan', 'Pham']

/** 80 made-up clients (first and last names paired so none repeat). */
export const DEMO_NAMES = Array.from({ length: 80 }, (_, i) => `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / FIRST.length) * 3) % LAST.length]}`)

/** Fictional numbers (555-0100 to 555-0199 are reserved for fiction), in the app's +1 storage format. */
export function demoPhone(i) {
  return `1 416-555-01${String(i % 100).padStart(2, '0')}`
}

/** Small seeded random generator, so a test can repeat a run exactly. Returns numbers in [0, 1). */
export function makeRng(seed = Date.now()) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)]
const overlaps = (a, b) => a.start < b.end && b.start < a.end
const overlapMin = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))

/**
 * One day for one tech. shifts / busy = [{ start, end }] in minutes after midnight (salon time),
 * services = [{ id, name, price, duration }] this tech can do. Returns [{ serviceId, start, end, price }].
 */
export function planTech({ shifts, busy = [], services, fill, rng, step = 15 }) {
  if (!shifts?.length || !services?.length || !(fill > 0)) return []
  const capacity = shifts.reduce((s, x) => s + (x.end - x.start), 0)
  const already = busy.reduce((s, b) => s + shifts.reduce((t, x) => t + overlapMin(b, x), 0), 0)
  const target = fill * capacity - already
  const taken = busy.map(b => ({ start: b.start, end: b.end }))
  const out = []
  let booked = 0
  const shortest = Math.min(...services.map(s => s.duration))

  for (let tries = 0; tries < 300 && booked < target - shortest / 2; tries++) {
    const svc = pick(rng, services)
    const d = svc.duration
    if (booked + d > target + 20) continue // don't overshoot by much
    const starts = []
    for (const sh of shifts) {
      const first = Math.ceil(sh.start / step) * step
      for (let s = first; s + d <= sh.end; s += step) {
        const slot = { start: s, end: s + d }
        if (!taken.some(t => overlaps(t, slot))) starts.push(s)
      }
    }
    if (!starts.length) continue
    // Mostly back to back (right after another booking or at the start of a shift), sometimes anywhere
    const snug = starts.filter(s => shifts.some(sh => sh.start === s) || taken.some(t => t.end === s))
    const start = snug.length && rng() < 0.7 ? pick(rng, snug) : pick(rng, starts)
    const slot = { start, end: start + d }
    taken.push(slot)
    out.push({ serviceId: svc.id, start, end: start + d, price: svc.price })
    booked += d
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * How a past visit was paid: credit 45%, debit 25%, cash 30%; 4 in 5 leave a tip
 * of 10-20% of the service price, rounded to the dollar.
 */
export function demoPayment(rng, subtotal) {
  const r = rng()
  const method = r < 0.45 ? 'credit' : r < 0.7 ? 'debit' : 'cash'
  const tip = rng() < 0.8 ? Math.max(1, Math.round(subtotal * pick(rng, [0.1, 0.15, 0.15, 0.18, 0.2]))) : 0
  return { method, tip }
}

/** started / completed / booked, from the visit's times and the current salon time. */
export function demoStatus({ date, start, end }, today, nowMin) {
  if (date < today) return 'completed'
  if (date > today) return 'booked'
  if (end <= nowMin) return 'completed'
  if (start <= nowMin) return 'started'
  return 'booked'
}
