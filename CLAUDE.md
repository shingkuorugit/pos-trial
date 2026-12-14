# CLAUDE.md — Nail Salon POS & Payroll App

## Project Overview

A web-based Point-of-Sale and payroll management app for a nail salon. Replaces paper slips and manual Excel entry. The goal is to eliminate ~1 hour/day of daily close work and ~3 hours/week of payroll calculation.

The app handles:
- Digital service slip entry (replaces handwritten slips)
- Automatic daily close reconciliation (cash / credit / debit / gift card)
- Weekly payroll calculation per nail tech (commission + tips)
- Admin backend to manage services, pricing, techs, and tax rate
- Excel/CSV export for records and reporting
- Client return-visit tracking

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Frontend | React (Vite) | Fast dev, great mobile-responsive support, easy to extend to React Native later |
| Backend | Node.js + Express | Simple REST API, easy Excel export with exceljs |
| Database | PostgreSQL (via Supabase) | Free tier, managed, real-time capable, easy to query for reports |
| Auth | Supabase Auth | Role-based (owner, manager, nail tech), supports email/password |
| Excel Export | exceljs | Mature library, formatted exports |
| Hosting | Vercel (frontend) + Supabase (backend/db) | Free tiers, zero-ops |
| Styling | Tailwind CSS | Responsive by default, fast to build clean UI |

**Mobile path:** The React frontend is built mobile-responsive from day one. Future upgrade to React Native / Expo shares business logic.

---

## Roles & Permissions

| Role | Capabilities |
|---|---|
| **Owner** | Full access: all slips, all reports, payroll, admin backend, daily close, export |
| **Manager** | Everything Receptionist can do + reports, close history, batch import — cannot edit admin settings or view payroll $$ |
| **Receptionist** | Front desk: calendar for every tech, walk-ins, checkout, all slips (edit/void before close), daily close |
| **Nail Tech** | Can only create/view their own slips for the current day; own appointments; My schedule |

Roles live in `user_profiles.role` (rank: owner > manager > receptionist > tech, see `client/src/utils/roles.js`). Only `/api/users` (service role, owner-verified) can create logins or change roles/tech links — migration 026 removed client write access. Any role can also be linked to a tech profile (`user_profiles.tech_id`, mirrored in `nail_techs.user_id`). Role changes are written to the activity log.

**Permissions are enforced in the database** (migration 027, RLS + helpers `app_role()`, `app_tech_id()`, `app_is_front_desk()`, `app_is_owner()`, `app_can_see_slip()`, `app_can_edit_slip()`, `app_can_edit_appt()`). Techs: only slips they created or worked on; edit own slips today/yesterday, never void; own appointments/blocks/day changes only. Front desk: all slips, appointments, regular hours, daily close. Owner only: payroll, settings, services, techs, time off/closed dates, deleting clients. Hiding something in the UI is not enough — add/adjust the policy too. Test with PGlite (`set role authenticated` + `request.jwt.claim.sub`).

---

## Core Data Models

### `service_catalog`
```
id, name, category, price, is_active
```
Example: `{ name: "Gel Manicure", category: "Manicure", price: 45.00, is_active: true }`

### `nail_techs`
```
id, name, commission_pct (e.g. 0.45), is_active, user_id (FK to auth)
```

### `clients`
```
id, name, phone (optional), email (optional), visit_count, last_visit_date, notes
```

### `slips`
```
id, date, client_id, created_by (user_id), status (open | closed)
discount_amount, discount_reason,
payment_cash, payment_credit, payment_debit, payment_gift_card,
tax_rate (snapshot at time of slip), subtotal, tax_amount, total,
is_voided
```

### `slip_line_items`
```
id, slip_id, service_id (FK), tech_id (FK), price_override (nullable),
commission_base (price before discount), commission_amount
```

### `slip_tips`
```
id, slip_id, tech_id (FK), cash_tip, card_tip
```

### `daily_close`
```
id, date, expected_cash, expected_credit, expected_debit, expected_gift_card,
actual_cash, actual_credit, actual_debit, actual_gift_card,
variance_cash, variance_credit, variance_debit, variance_gift_card,
closed_by (user_id), closed_at, notes
```

### `payroll_runs`
```
id, week_start, week_end, generated_by, generated_at
```

### `payroll_line_items`
```
id, payroll_run_id, tech_id, total_commission, total_tips_cash, total_tips_card,
total_payout, slip_count
```

### `settings`
```
key, value
```
Stores: `tax_rate`, `salon_name`, `currency`

---

## Business Logic Rules

### Commission Calculation
- Commission is calculated on **service subtotal before tax**
- Each tech earns commission only on the **services they personally performed**
- When a discount is applied: commission is calculated on the **original full service price** — the discount reduces owner revenue only, not tech commission
- Formula: `commission_amount = service_price × tech.commission_pct`

### Tax Calculation
- Single fixed tax rate (configurable in admin settings)
- Applied to service subtotal: `tax_amount = subtotal × tax_rate`
- `total = subtotal + tax_amount`
- Tips are **not taxed**

### Tips
- Tracked per tech, per slip (split into cash tip and card tip)
- Tips go 100% to the tech — not included in commission base
- Tips are included in weekly payroll payout totals

### Payment Reconciliation
- A slip can have a **combination** of cash + credit + debit + gift card
- Constraint: `payment_cash + payment_credit + payment_debit + payment_gift_card = total`
- Gift cards: tracked as redemption value only (no gift card issuance in-app)

### Daily Close
- Sums all closed slips for the day
- Calculates expected totals per payment method
- Owner/manager enters actual counts
- App shows variance per method
- Daily close is locked once submitted; only owner can re-open

### Weekly Payroll
- Week runs Monday–Sunday (configurable)
- For each tech: `payout = Σ(commission_amounts) + Σ(cash_tips) + Σ(card_tips)`
- Commission pulls from all `slip_line_items` where `tech_id = X` within the week range
- Tips pull from `slip_tips` for the same period
- Payroll is exportable as Excel with one row per tech + breakdown columns

---

## App Structure / Pages

### Nail Tech View
- **New Slip** — primary action
  - Search/select or create client
  - Add services: pick tech (defaults to logged-in tech), pick service from catalog, price auto-fills (editable for overrides)
  - Multiple techs can be added to same slip (each line item = service + tech)
  - Add tip: cash tip and card tip fields per tech on the slip
  - Apply discount: dollar amount + reason field
  - Payment section: cash / credit / debit / gift card fields, running total shown
  - Submit → slip is saved and appears in today's list
- **My Slips Today** — read-only list of their own slips

### Manager / Owner View
- **Today's Slips** — full list, can open/edit any slip before close
- **New Slip** (same form as above, can assign any tech)
- **Daily Close** — reconciliation screen
- **Reports** — date range reports
- **Payroll** — weekly payroll generation (owner only)
- **Admin Settings** (owner only)

### Admin Backend (Owner only)
- **Services** — add/edit/deactivate services; set name, category, price
- **Nail Techs** — add/edit/deactivate techs; set name, commission %
- **Tax Rate** — single field, e.g. `13%`
- **Users** — assign login emails to tech profiles, set roles

---

## Slip Entry Form — Detailed UX

```
CLIENT
[ Search by name or phone ] [ + New Client ]

SERVICES
[ + Add Service Line ]
  Each line: [Tech ▼] [Service ▼] [$Price]  [🗑]

TIPS (per tech, auto-grouped from service lines)
  Tech A: Cash Tip [$___] Card Tip [$___]
  Tech B: Cash Tip [$___] Card Tip [$___]

DISCOUNT
  [ $Amount ] [ Reason ]

SUMMARY
  Subtotal:       $___
  Discount:      -$___
  Tax (13%):      $___
  Total:          $___
  Tips Total:     $___
  Grand Total:    $___

PAYMENT
  Cash:       [$___]
  Credit:     [$___]
  Debit:      [$___]
  Gift Card:  [$___]
  Remaining:  $___   ← must reach $0 to submit

[ Save Slip ]
```

---

## Daily Close Screen

```
DATE: [Today's Date]

               EXPECTED    ACTUAL     VARIANCE
Cash           $___        $___       $___
Credit         $___        $___       $___
Debit          $___        $___       $___
Gift Card      $___        $___       $___
─────────────────────────────────────────────
Total          $___        $___       $___

Slip Count: ##   Total Revenue: $___   Total Tips: $___

Notes: [___________________________]

[ Submit Daily Close ]   [ Export to Excel ]
```

- Expected values are auto-calculated and locked
- Actual values are entered by staff
- Variance highlights in red if non-zero

**Envelope Summary** (printable / exportable):
```
Date: ___
Total Sales: $___
Cash in Envelope: $___
Credit Receipts: $___
Debit Receipts: $___
Gift Card Redeemed: $___
Closed by: ___
```

---

## Payroll Screen

```
WEEK: [Mon Apr 14] to [Sun Apr 20]  [ Generate Payroll ]

TECH NAME    SLIPS   COMMISSION   CASH TIPS   CARD TIPS   TOTAL PAYOUT
Tech A         12     $540.00      $80.00      $45.00       $665.00
Tech B          9     $405.00      $60.00      $30.00       $495.00
─────────────────────────────────────────────────────────────────────
TOTAL          21     $945.00     $140.00      $75.00      $1,160.00

[ Export to Excel ]
```

Clicking a tech row expands to show slip-by-slip breakdown.

---

## Excel Export Formats

### Daily Export (`daily_close_YYYY-MM-DD.xlsx`)
Built in the browser by `client/src/utils/dailyCloseExport.js` (exceljs, loaded only when Export is pressed; `dailyCloseExport.test.mjs`). **Sheet 1 "Daily Close" is the print copy**: US Letter portrait, fit to exactly one page, six columns (A:F), 0.5" margins, footer with date + page; it holds revenue summary, payment reconciliation, cash adjustments, staff breakdown and notes. The wide **Day Detail** totals row lives at the top of **sheet 2 "Slip Detail"** (landscape, fit to one page wide, slip header row repeats), above the one-row-per-slip table. Keep sheet 1 within six columns so it stays printable.
Sheets:
1. **Summary** — totals by payment method, variance
2. **Slip Detail** — one row per slip: Client, Techs, Services, Subtotal, Discount, Tax, Total, Cash, Credit, Debit, Gift Card, Tips
3. **Tech Summary** — per tech: service revenue, commission earned, tips

### Payroll Summary (Payroll → Payslips card → third button, owner password like the others)
`client/src/utils/payrollSummary.js` (`summarizePayroll`, exceljs workbook, `payrollSummary.test.mjs`): for the From/To dates picked in that card, one row per tech who worked (Tech Name, Days Worked = distinct slip dates with a service or tip, Revenue Total = Σ service line prices, Commission Rate, Total Commission = revenue × the tech's current rate (same formula as the payslip sheet), Cash Tips, Credit Tips, Total Tips, Total Payout) plus a TOTAL row. Voided slips ignored. **One landscape US Letter page** (fit to 1×1, 0.5" margins, footer with the dates + print date) for the owner to print: `payroll_summary_<from>_to_<to>.xlsx`.

### Payroll Export (`payroll_week_YYYY-MM-DD.xlsx`)
Sheets:
1. **Payroll Summary** — one row per tech with all columns
2. **Detail by Tech** — separate section per tech, slip-by-slip

---

## Remaining Questions for Owner (to finalize before build)

These 30 questions came out of the scoping process. Answers will refine the spec:

**Payment & Pricing**
1. What is the current tax rate? (e.g. Ontario HST = 13%)
2. Are all services taxable, or are some tax-exempt?
3. Can a nail tech override the service price on a slip, or is the catalog price always enforced?
4. Are there membership or loyalty discounts that repeat automatically, or are all discounts manual?
5. What currency? (CAD assumed)

**Gift Cards**
6. Are gift card balances tracked anywhere, or just the redemption dollar amount recorded per slip?
7. Can a gift card cover only part of the bill (combined with cash/credit)?

**Techs & Commission**
8. Do commission percentages ever change mid-week, or only at the start of a new period?
9. Are there any techs paid a flat hourly rate instead of commission?
10. If a tech is removed/deactivated, should their historical slips and payroll still be visible?

**Slips & Workflow**
11. Can a slip be edited after it's been submitted but before daily close? By whom?
12. Can a slip be voided? What happens to the revenue and commission?
13. Is there a situation where a service is performed but no client name is recorded (e.g. walk-in who doesn't give a name)?
14. Are there "add-on" services that are always attached to a main service (e.g. nail art add-on to gel manicure)?
15. Do you need a "notes" field on the slip for special instructions or observations?

**Daily Close**
16. What time does the business day typically end? Should slips created after midnight count toward the previous day?
17. If the daily close has a cash variance, is there a workflow for investigating or correcting it?
18. Does the owner want to receive an automated email or summary at end of day?

**Payroll**
19. Does payroll week always run Monday–Sunday, or does it follow a different schedule?
20. Are there any deductions from payroll (e.g. product fees, station rental)?
21. Are card tips paid out in cash by the owner, or via e-transfer/check?
22. Do techs see their own payroll summary in the app, or is that owner-only?

**Client Tracking**
23. What client info is collected beyond name? (phone, email, birthday?)
24. Should the app show the tech a client's visit history when creating a slip?
25. Is there a "VIP" or tier system for repeat clients that affects pricing?

**Reporting**
26. Beyond daily close and payroll, what other reports does the owner look at? (e.g. top services by revenue, busiest days, revenue per tech over time)
27. How far back does historical data need to go? Is there existing Excel data to import?

**Access & Security**
28. Should nail techs be able to see each other's tips or commission rates?
29. Does the owner want a PIN-based quick login for the shared in-salon device, in addition to full login?
30. Should the app work offline (e.g. if salon WiFi goes down) and sync when back online?

---

## Development Phases

### Phase 1 — Core POS
- Auth + roles
- Admin backend (services, techs, tax rate)
- Slip entry form
- Today's slip list

### Phase 2 — Daily Close
- Daily close reconciliation screen
- Excel export (daily)
- Envelope summary printable view

### Phase 3 — Payroll
- Weekly payroll generation
- Payroll Excel export
- Tech payroll detail view

### Phase 4 — Clients & Reports
- Client database + visit tracking
- Date range reports
- Dashboard with key metrics

### Phase 5 — Polish
- Mobile-responsive refinement
- Offline support (if needed)
- React Native port (future)

---

## File Structure (suggested)

```
nail-salon-app/
├── client/                    # React + Vite frontend
│   ├── src/
│   │   ├── pages/
│   │   │   ├── SlipForm.jsx
│   │   │   ├── SlipList.jsx
│   │   │   ├── DailyClose.jsx
│   │   │   ├── Payroll.jsx
│   │   │   ├── Clients.jsx
│   │   │   ├── Reports.jsx
│   │   │   └── admin/
│   │   │       ├── Services.jsx
│   │   │       ├── Techs.jsx
│   │   │       └── Settings.jsx
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── utils/
│   │   │   └── calculations.js   # commission, tax, totals logic
│   │   └── lib/
│   │       └── supabase.js
├── server/                    # Express API (if not using Supabase edge functions)
│   ├── routes/
│   ├── services/
│   │   ├── slipService.js
│   │   ├── payrollService.js
│   │   └── exportService.js   # exceljs
│   └── index.js
├── supabase/
│   ├── migrations/
│   └── seed.sql
└── CLAUDE.md
```

---

## Database setup & multi-salon

- This repo is the **core**; each salon is a cloned repo that pulls core via the "Core update" GitHub Action (see `NEW_SALON.md`).
- New salon DB = run `supabase/setup.sql` (generated from `supabase/migrations/` by `node supabase/build-setup.mjs`; never edit it by hand). `schema.sql` is outdated: don't use it.
- Every migration must run cleanly on a brand-new DB **and** be safe to re-run (if not exists / to_regclass guards). After adding one, rebuild setup.sql.
- Salon-only migrations are numbered 100+.
- **Avoid editing `.github/workflows/` in core.** The Core update action pushes with the salon repo's built-in token, which GitHub forbids from changing workflow files: any core change there makes every salon's next Core update fail at "Open or update the pull request" (`refusing to allow a GitHub App to create or update workflow`). If it must change, each salon needs one hand merge (`git fetch core && git merge core/main` in the salon repo with the owner's own login, push `core-update`, open the PR); later updates then work again.
- **Core version**: `client/src/version.js` `CORE_VERSION`, shown at the bottom of Admin → Settings (Salon & payments) with the build date + commit (`vite.config.js` injects `VITE_BUILD_SHA` / `VITE_BUILD_TIME`). **Bump it with every core change** (new feature → minor, fix → patch). Salon repos never edit it, so after a Core update the salon shows core's number; the Core update PR body states the version it brings.

## Key Constraints & Non-Goals

- **Loyalty program is seasonal**: runs only when `app_settings.loyalty_enabled = 'true'` (Admin → Settings switch, saves instantly; `hooks/useLoyalty.js`). Off = no earning/redeeming, Loyalty tab + client credit badges hidden; balances kept. "Reset all credits" (owner password re-entry + typing RESET) zeroes `clients.referral_credits`. **Owner can add credits to any client** (core 1.23.0, migration 052): Loyalty page → "Add credits to a client" (`components/AddCredits.jsx`, owner only, client search + number + optional reason) → `db.addClientCredits` → RPC `adjust_client_credits` (owner-only in the DB via `app_is_owner()`, 1–1000, never below 0, logged to the activity log as entity `client`, action `credits_adjusted` with old → new balance and the reason).
- **No gift card issuance** — only redemption tracking
- **No inventory management**
- **Customer-facing surface is limited to the public booking page** (`/book`) — it can only list free slots and create/cancel bookings, via server functions in `api/` using the service role. Never expose staff tables to the anon key.

---

## Booking System

Built in phases: 1) shifts, service durations, Appointment Settings · 2) staff calendar + Checkout → slip · 3) public booking page · 4) emails (disabled until salon has an email domain).

- Schema: `supabase/migrations/020_booking.sql`. Scheduling + Toronto time zone logic (pure, shared with API): `client/src/utils/schedule.mjs`. Appointment times are stored as UTC `timestamptz`; always convert with `salonToUtc` / `utcToSalon`, never the browser's local time.
- Staff calendar: `client/src/pages/Calendar.jsx` + `client/src/components/calendar/`. Checkout = `/slips/new?appointment=<id>`; saving the slip marks the appointment `completed` and sets `slip_id`.
- Shifts: a regular pattern repeating every 1–4 weeks from a start date, plus single-day changes. Precedence for a date (highest first): salon closed (`time_off.tech_id is null`) → tech time off → single-day override → regular pattern.
- Service duration = longest any tech takes (one value per service). `tech_services` = which techs may do which service.
- Double-booking is prevented in the DB by an exclusion constraint on `appointment_items` (staff can override with `enforce_no_overlap = false`; online bookings never).
- Booking rules live in `app_settings` keys `booking_*` (interval, min notice, max advance, 24h cancel cutoff, approval threshold $ pre-tax, max group size 4).
- Online bookings above the approval threshold get status `pending` and hold the slot until owner/manager approves.
- Groups either start together (default) or "take turns" (`maxStay` minutes sent by `/book`): guests may start later, back to back, as long as the whole visit fits in `maxStay`. The client sees the exact per-guest schedule (`plan` action) and confirms it before booking. Rescheduling keeps each guest's start offset.
- **"Start together" always gets some built-in slack server-side** (`validMaxStay` in `api/_lib/booking.mjs`: a group request is never searched with `maxStay` below `AUTO_SPREAD_CAP`, 180 min, even if the client sent 0 — a caller-chosen "take turns" window above that is still honoured) — so if the requested techs can't all start at the exact same instant on a given day (e.g. one is free 10 minutes later), the closest achievable combination still turns up instead of that day showing no availability at all. `findStartTimes` (`client/src/utils/availability.mjs`, shared pure logic) returns `[{ start, spread }]` — `spread` = minutes between the earliest and latest guest's own start (0 = simultaneous) — instead of a bare array of minutes; every caller of `validMaxStay` (`availability`, `plan`, `book`, `reschedule`, `reschedule-availability`) goes through the same function, so a time the availability search offers always re-solves the same way when booked. On `/book`, `DateTimePicker.jsx` highlights the smallest-spread option(s) for a date in green ("Closest") whenever that date actually has more than one distinct spread on offer (solo bookings, spread always 0, never get this treatment). `ScheduleBreakdown` already lists every guest's own start/end per service unconditionally, so picking any option — simultaneous or the closest near-miss — shows the full per-guest breakdown before confirming.
- "Any professional" = fair share: the qualified, free tech with the **least commission that day** (non-voided slips + price × commission % of bookings not yet checked out); the tech already doing that guest's previous service is kept. Owner/reception rebalance by moving appointments on the calendar.
- Cleanup time (`booking_cleanup_min`, default 5) is kept between different clients for the same tech in online availability (not between one person's services, not around blocked time). Staff bookings on the calendar don't enforce it; the calendar shows it as a hatched strip after each appointment. The staff appointment form shows a "fair share" tech suggestion per service (owner only since core 1.66.5 — managers and reception no longer see it; no $ shown) using the same logic — busy/commission data comes from `client/src/utils/dayLoad.mjs`, shared with the API. Start times offered = interval grid + each "free again after booking + cleanup" moment, so cleanup doesn't waste a whole interval.
- Customers must give name, phone and email. Matched to an existing client only when phone (or email) **and** first + last name match (`sameName` in `api/_lib/booking.mjs`, accents/case/middle names ignored); otherwise a new client is created so two people never share a history. **Account takeover guard (core 1.48.0):** because a name + phone match is enough to land on an existing client, an online account can be created from a booking (`account-create`, the Google booking attach, the confirmation-screen offer, `claim-info`, Manage booking's `canCreateAccount`, the email's claim card) only when `bookingEmailMatchesClient`: the booking's email equals the client's email on file, or the client has no email AND no visits (non-voided slips). Otherwise the confirmation says "You may already be a client here. Ask the salon to send you an invite" and the Rewards page says the same. `findOrCreateClient` fills a blank client email only for clients with no visits yet. **Google replaces the typed email:** after a Google sign-up from a booking, `useGoogleEmail` writes the verified Google address onto the client record and their pending/booked appointments (marketing consent off if it changed). The password box keeps the booking email; a hint points to Google when the email is wrong. Clients sharing a phone or email show under Clients → duplicates for staff to merge.
- Public pages: `/book` (booking flow) and `/book/manage` in `client/src/pages/book/`. They call only `POST /api/booking` (`api/booking.mjs` on Vercel; the same handler `api/_lib/booking.mjs` is mounted in `server/index.js` for local dev). Free times come from `client/src/utils/availability.mjs` (shared with the server; keep it pure).
- Every appointment has a **booking ID** (`appointments.booking_code`, migration 029): 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), set by a DB trigger on insert. Shown on the booking confirmation, on `/book/manage` and in the staff appointment details.
- "Manage booking" lookup is **booking ID** or **phone + last name** (owner's choice), sharing one failed-attempt limit (`booking_rate_hits`, migration 021). Phone + last name can only **view** upcoming bookings and send a change request; **cancel / reschedule need the booking ID** (`loadForChange` in `api/_lib/booking.mjs`), and phone lookups never reveal it. Signed-in clients have it. Client passwords: 8+ chars, common/name/email-based ones refused (`weakPasswordReason`). The owner plans to switch to email-based verification once Resend is set up. Lookup returns each booking's `manage_token`, which authorises cancel/reschedule.
- Public anti-spam limits (booking, lookup, change request) are skipped when a front-desk/owner user is signed in to the staff app in the same browser (`bookingApi` sends `X-Staff-Token`, `isStaff()` verifies it). Login/password limits always apply.
- Customer cancellations/reschedules set `seen_by_staff = false` so they show in the staff bell/badge.
- **Client profile** (migration 032): signed-in clients set favourite techs (max 3, listed first with ★ on `/book`, cached on device) and marketing consent (`clients.marketing_opt_in` + `marketing_consent_at` + `_source` online/staff — CASL proof; staff can record in-person consent on the client profile), and change their password (`account-password`, signs out other devices). Name/phone/email stay staff-edited: `Clients.jsx` → `ClientDetail` (click a client) has an **Edit** button over phone/email/notes (`db.updateClient`), and `ClientChoices` has a tappable chip picker for favourite techs (same cap of 3, saves immediately via `db.setPreferredTechs`) alongside the marketing-consent toggle. `clients` RLS already allowed any signed-in staff role to update (migration 027); no new policy needed.
- **Client accounts** (migration 031, `/book/account` = `pages/book/MyAppointments.jsx`): email + password, **separate from staff auth** (`client_accounts` / `client_sessions`, RLS on, no policies — only `api/_lib/booking.mjs` touches them; hashing/sessions in `api/_lib/clientAuth.mjs`, scrypt + SHA-256 of a device token). Creating one requires a booking's manage token **and** its booking ID (shown after booking / typed on Manage booking) — never phone + last name alone. Login email = booking email. Visit history (non-voided slips) is shown **only** to signed-in clients; guest lookups return upcoming bookings only. No email reset yet (no domain): staff use "Reset login" on the client profile (`reset_client_account()`, front desk only); merges keep the account (`move_client_account()`) and re-point appointments.
- **Client email verification, email change & password reset** (migration 047 `client_email_tokens`, RLS on/no policies; actions in `api/_lib/booking.mjs`, emails in `api/_lib/accountEmail.mjs` (pure, `accountEmail.test.mjs`), pages `AccountSecurity.jsx` + `PasswordReset.jsx`): these are **security emails — not gated** by the owner's client-email switches, but need `RESEND_API_KEY` + `EMAIL_FROM_ADDRESS` (`emailConfigured()`); without them every part stays inert and the old behaviour (staff **Reset login**, no verification) remains. **Verify:** `account-create` emails a 6-digit code (30 min, 5 wrong tries, 5 sends/hour); `VerifyEmailCard` on My Appointments takes it (`account-verify-send` / `account-verify`) and sets `client_accounts.email_verified_at`. With email set up, **visit history stays hidden until verified** (`account-me` returns `historyLocked`, `emailEnabled`). Invite-link accounts are verified from the start. **Change email** (`ChangeEmail`): password + new address → code to the NEW address (`account-email-change` / `account-email-confirm`) → updates `client_accounts.email` and `clients.email` (service role, so the 045 trigger doesn't block), marks verified, switches marketing consent off. **Forgot password:** `/book/forgot` → `account-forgot` always answers the same (limits 6/device and 3/email per hour), emails a one-hour single-use link `/book/reset?t=` (`account-reset-info` / `account-reset`: sets the password, marks the email verified, signs out all devices, signs in). Every `sendClientEmail` here is `await`ed (Vercel freezes after the response). **Activity log options (1.19.0, Admin → Security, both OFF by default):** **Record staff sign-ins** (`app_settings.login_tracking`, migration 049 `staff_devices`, RLS on/no policies): after a successful staff login the browser calls `POST /api/login-event` (`api/login-event.mjs` → `api/_lib/loginEvent.mjs`, Bearer + staff check, also mounted in `server/index.js`) with a random id from `localStorage.staff_device_id` (`lib/loginEvent.js` `reportLogin`, called from `Login.jsx` + `StaffJoin.jsx`, never blocks); the server reads the IP (`x-forwarded-for`), browser/OS from the User-Agent, and writes an activity row (`entity 'login'`, `action 'login'`) — **flagged only when the device is new for a person who already has other devices** (their first device is the baseline; a known device on a new network is just noted, because mobile/home IPs change constantly). It never blocks a login. IPs are stored per device (last 10); no geo lookup (would send staff IPs to a third party). **Staff money review** (`staff_review_enabled`): `components/StaffMoneyReview.jsx` + pure `utils/staffReview.mjs` on the Activity page (owner) — per login (slips.created_by; the shared kiosk login = "the front desk"): sales, discounts (count, %, biggest + reason), lines priced below today's menu price (custom-price services ignored), daily closes balanced/variance by `closed_by`. Not built: failed-login capture (Supabase handles those, not us), logins outside opening hours, a daily digest email. **Admin → Security (1.18.0, `/admin/security`, `pages/admin/SecuritySettings.jsx`, `utils/security.mjs` + `hooks/useSecurity.js` / `useIdleSignOut.js`, test `security.test.mjs`):** all optional switches OFF by default, instant save. **Sign out after inactivity** (`app_settings.idle_logout_min`, '' = off, owner + manager only — the receptionist login is the shared kiosk so it is never timed out; activity is shared across tabs via `localStorage.last_activity`; Login shows a note once). **Hide client phone/email** (`hide_client_contact`, 'true' = receptionist + tech see `•••-•••-0101` / `j•••@gmail.com`; screen-level only — NOT enforced by RLS, staff can still search by phone; masked in Clients, client profile, appointment details, slip-form client search, checkout client card). **Export log** (migration 048, `log_export()` RPC, entity `export`): `ExportButton` (owner-only + password re-entry, already so before) now writes every export to the activity log (`logAs` prop = label). The Admin → Checkout `1234` default-code reminder also shows on the Security page. **On/off switch (1.17.2):** Admin → Settings → Emails → "Online account security emails" (`app_settings.account_email_security`, only the literal `'true'` turns it on, **default OFF**, instant save). Off = no verify/reset/change/alert emails, no history lock, the Forgot-password page says to call the salon, and staff **Reset login** is the only recovery; `accountEmailsOn(settings)` = switch AND `emailConfigured()`. **Product rule: every security feature that adds steps for owners/clients ships as an owner switch, OFF by default, so simple salons are never forced into it.** **Hardening (1.17.1):** passwords are also checked against the Have I Been Pwned range API (`isBreachedPassword`, only a 5-char SHA-1 prefix leaves the server, fails open); a heads-up email goes to the account's address after a password change/reset, an email change (to the OLD address, new one masked) and account deletion (`alertEmail`, `sendSecurityAlert`); My Appointments has **Sign out of all devices** (`account-signout-all`), **Download my data** (JSON built in the browser from `account-me`) and **Delete my online account** (`account-delete`, password required; removes the login only, the client record and visits stay with the salon). **Not built:** 2FA / passwordless login, a full erasure workflow, an outside security review.
- **Continue with Google** (core 1.22.0, migration 051, `api/_lib/googleSignin.mjs` pure + `googleSignin.test.mjs`; flow in `api/_lib/booking.mjs` `googleRedirect` / `googleAccountFor`): optional, owner switch `app_settings.google_signin` (Admin → Settings → Emails, **default OFF**) AND `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` in the salon's Vercel project (`googleOn()`; booking `config` returns `googleEnabled`, which shows `GoogleButton` on the My Appointments login). Client accounts are our own system, not Supabase Auth, so this is plain OAuth code flow on the salon's OWN address: button = link `/api/booking?google=start` → Google → redirect URI **`<site>/api/booking`** (register exactly that in Google Cloud; `siteBaseUrl`) → server checks the state cookie, exchanges the code, requires a **verified** Google email (id_token aud/iss/exp checked) → session token handed over in the `#fragment` of `/book/google` (`GoogleLanding.jsx` saves it). Google never shows a supabase.co address. Matching: same `google_sub` → that account; account with that email → linked (an account whose email was NEVER verified loses its password and other sessions, since whoever set it may not own the inbox); else the one client record with that email (no account), else a new client. Accounts start verified; `client_accounts.password_hash` is now nullable (Google-only: `profile.hasPassword = false` hides Change password / Change email and the delete form's password box; server refuses those actions without a password). No new rate-limit key besides `google:<ip>`. Sign-in screen name/logo come from the Google Cloud consent screen (Branding), not our code. A shared Google app across salons works (each salon's domain added as a redirect URI) but shows one name for all.
- **Google on the booking flow (core 1.24.0):** `/book` offers it **before** booking (details step, "Sign in with Google", only when `config.googleEnabled` and signed out) and **after** booking (confirmation, "Sign up with Google" above the password form). Before: `BookingPage.saveDraft` keeps the picks (guests, add-ons, professionals, group "take turns" window, chosen time) in `sessionStorage.book_draft_v1` (30 min, this tab only), the link carries `back=book`, `GoogleLanding` (`#…&b=book`) fills the contact details from `account-me` and returns to `/book?resume=1`, which restores everything and re-requests the exact schedule (`readDraft`, a taken time falls back to the time step) — nobody picks services again. After: the link carries the booking's manage token + booking ID, kept in the `g_ctx` cookie (`cleanCtx`/`ctxCookie`, `googleSignin.mjs`), and the callback attaches the new account to THAT booking's client (same proof as a password account) even if the Google email differs from the booking's. Note the token + ID travel in the GET query of `/api/booking?google=start` (visible in that salon's Vercel request logs, like the `?code=` Manage-booking link).
- **Credits card (core 1.49.0):** every place a client sees what a booking earns uses one brand-colour card, `pages/book/PointsCard.jsx` (pure maths in `utils/pointsBar.mjs`, `pointsBar.test.mjs`, shared with the API): big balance, "+N pending" pill, a bar whose **full width = the reward goal** (`loyalty_reward_goal`), **solid = credits already earned**, **striped = credits still to come** (floor(subtotal / spend) per booking, added at checkout), legend, and one line ("After your Dec 15 visit you'll have 395, just 105 from $25 off."); "Rewards" toggles how it works. Used by My Appointments (`RewardsCard`: pending = all upcoming bookings), signed-in Review & confirm and its confirmation (`CreditsCard`: this booking), the guest confirmation's save card (`PointsBar` only, earned 0), `/book/claim`, and the email claim card (table bar; mail apps without CSS gradients show a lighter solid). No goal set = no bar. Booking `config.loyalty` and `claimFor` now also send `goal`.
- **My Appointments layout (core 1.42.0; client notes = migration 053):** a client home built from `pages/book/AccountHome.jsx`: greeting → verify-email card → **Your next visit** (`NextVisitCard`, the first upcoming booking on a brand-colour card: date, time · length, each guest's services + tech, **Add to calendar** (`.ics` from pure `utils/icsFile.mjs`, 2-hour reminder), **Reschedule** (same as Manage booking; inside the cutoff or without the booking ID it opens the change request), **Directions** (config `directionsUrl` = the email's directions link from `salon_address` / `salon_maps_url`), **Need to cancel?**) → other upcoming bookings ("Also coming up") → **Time for a refresh?** (`RefreshCard`, only with no upcoming booking: the latest visit still bookable online, "It's been 3 weeks since your … with <tech>", that tech's next 3 openings from the normal `availability` action (14 days), each a link straight to that time, "Book again with <tech>", "Book something else") or, for an account with no visits/bookings, **Welcome** (`WelcomeCard`) → **Rewards** (`RewardsCard`, only while `loyalty_enabled`; credits, $ value, "How it works" from `loyalty_spend_threshold` / `loyalty_credit_value`; progress bar to the owner's **reward goal** `app_settings.loyalty_reward_goal` (credits, Admin → Loyalty, blank/0 = no bar; display only, credits stay usable any time); `account-me` `loyalty.spend` / `loyalty.goal`) → **Recent visits** (3, See all, Rebook each) → **Preferences** (Notes for staff, Offers & news by email Turn on/off instantly, Account settings = Change email / Change password / Download / Delete) → Log out; sticky "Book an appointment" footer. **Rebook links** are pure `utils/rebook.mjs` (`visitToItems`, `visitTech`, `rebookLink`, `parseRebook`; `rebook.test.mjs`): `/book?svc=<main>~<addon>,<main>&tech=<id>&date=&start=`; `BookingPage` applies it once after `config` loads (`applyLink`: services → time step, tech = solo choice if they can still do every service, a given time is checked with `plan`); `?tech=` alone shows "Booking with <name>" on the services step. `account-me` history lines now carry `serviceId` / `techId`. Favourite techs are no longer edited on this page (the booking page still lists saved favourites first). Not built: a first-visit bonus, carrying leftover spend toward the next credit (credits are floor(subtotal / threshold) per slip), emails about last-minute openings.
- **Always allow cancelling online** (core 1.28.0, `app_settings.booking_cancel_anytime`, Online booking → rules, saved with the page's Save bar, **default OFF**): when on, a client with the booking ID can cancel any time until the visit starts, even inside the cancel cutoff, so the slot reopens at once (`canCancel` in `api/_lib/booking.mjs` → `canCancel` on every booking summary; `cancel` uses it; the staff email says it was inside the notice window). Rescheduling still needs the cutoff (`canChange`), "Request a change" still shows inside it, and Terms (`legal.mjs`, `cancelAnytime`) say so. Cancelling still needs the booking ID — phone + last name can't cancel. No migration.
- **Change requests** (migration 030): inside the cancel cutoff, `/book/manage` offers "Request a change" (API action `request-change`, max 500 chars) → `appointments.change_request*`. It stays in the staff bell (`ALERT_FILTER` in `lib/db.js`) until front desk clicks "Mark as handled" in AppointmentDetails; staff call the client and make the change themselves.
- Walk-in board (Calendar → Walk-in, `components/calendar/WalkInModal.jsx`): `techsForWalkIn` in `availability.mjs` ranks techs for "start now" (fair share) or their next free time.
- After checkout of a known client, `components/RebookPrompt.jsx` offers "book next visit" → opens Calendar with the new-appointment form pre-filled (router state `rebook`). Calendar also opens one appointment from `?appt=<id>`.
- Lunch breaks = `blocked_times` with reason "Lunch" (`LUNCH_REASON` in `utils/calendar.js`); default length `app_settings.lunch_duration_min` (30). Block Time / Lunch dialog (`components/calendar/Dialogs.jsx`) can repeat a new block daily (working days) or weekly up to 26 weeks, skipping days off and already-blocked times. Blocked time is never offered online.
- Daily Close shows `components/EndOfDayCheck.jsx`: today's appointments not checked out + (owner) flagged staff actions.
- Custom-price services can have `service_catalog.quick_prices` (one-tap amounts) — used in the TBD price box, appointment form and slip form.
- **`/book` shows tax**, computed from `app_settings.tax_rate` (`settings.taxRate` in `api/_lib/booking.mjs`, added to `loadSettings`): `summarize()` now returns `subtotal` / `taxRate` / `taxAmount` alongside `total` (which means the **after-tax** total here, unlike a slip's own `total`), passed through every one of its callers (`plan`, `book`, `reschedule`, and both booking-lookup actions) so it's consistent everywhere a booking's summary shows — the Details step, the confirmation screen, Manage booking, and My Appointments. `config` also exposes `taxRate` so the Time step's running "Your services" total (computed client-side, before a specific time is picked) can show the same Subtotal/Tax/Total breakdown. `BookingSummary` (`BookingPage.jsx`) falls back to a single "Total" row with no tax breakdown when `taxRate` is 0 (nothing configured). Tips aren't collected online, so nothing but services is taxed; a custom-priced ("TBD") service's own tax is folded into its "+ TBD" the same way its price already is.

## Booking menu: categories, add-ons & pick-one groups (migrations 035–036)

- **Categories are objects** (`service_categories`, migration 036): `name` (unique; renaming updates all its services + the row via `db.renameCategory`), `is_addon`, `hidden_online`, `sort_order`. A service's add-on status is **purely its category's** `is_addon` — the per-service `service_catalog.is_addon` flag and the `service_addons` links (migration 035) are superseded; 036 migrates the old data in. `service_catalog.exclusive_group` (per-service pick-one conflict groups, e.g. "Hands" = Bio Gel/Acrylic) is kept as-is. A category with no row yet falls back to the name heuristic `isAddonCategory()` in `utils/serviceOrder.mjs`.
- **Add-on categories that are also mains** (migration 040, `service_categories.also_main`, only meaningful when `is_addon`): the category editor's "Also bookable on its own" tick. Its services stay add-ons under every main that offers them **and** appear in the `/book` menu as mains (config `isMain`; only when a bookable tech is ticked for them, like any main), and can offer add-on categories of their own (never themselves). `/book` sends `asAddon` per line; the API's `lineIsAddon` decides add-on vs main per line (pure add-ons/mains ignore the flag; reschedules, which carry no flag, treat a dual service as an add-on when the line before it offers it). The admin UI only shows the tick once 040 has run.
- **A MAIN category offers whole ADD-ON categories** (`main_category_addons`), not individual add-ons; it can exclude specific add-on services (`main_category_addon_exclusions`). All tables RLS everyone-reads / owner-writes. db helpers: `getServiceCategories`, `getMainCategoryAddons`, `getCategoryAddonExclusions`, `ensureCategories`, `saveCategory`, `renameCategory`, `setMainCategoryAddons`, `setCategoryExclusions`.
- **One menu page (Admin → Services) drives both the POS and `/book`.** Appointment Settings no longer has a Services section (just a link). Each service row has length (`duration_min`), "who can do it" (`ServiceTechsModal`, saves on its own), and "Online" (`bookable_online`); the edit form has labelled Name / Category (a dropdown of existing categories — create new ones with Add category) / Price. **One order everywhere**: categories and services reorder with arrows or drag (grip ⋮⋮, HTML5 drag & drop); category order is saved to `app_settings.booking_category_order` (what `/book` uses via `orderCategories`) **and** each `service_categories.sort_order` (add-on list order); service order = `service_catalog.sort_order`. The category gear no longer has an Order box. Renaming a category keeps its place in the order.
- **Floating Save bar** (`components/SaveBar.jsx`, always visible at the bottom: grey "All changes saved" / pink "Unsaved changes", Discard, warns on leave) on Admin → Settings (main form + email details), Appointment Settings (booking rules), Services (all field edits + order, batched) and Tech profile (profile / services / regular hours cards share one bar via `useSaveGroup`). Instant switches, uploads, add/create forms and pop-ups keep their own behaviour. Any new settings page should use SaveBar instead of an in-page Save button.
- **Admin → Services:** **Add category** button creates an empty category row (`db.ensureCategories`); the list shows every `service_categories` row, so empty categories appear (with "Add a service here" and a delete button only while empty, `db.deleteCategory`); each header's + opens Add Service with that category preset. Each category header has an edit (gear) → `CategoryEditor` (rename, order, add-on toggle, hide-online toggle; for mains: pick offered add-on categories + untick add-ons to exclude). Category edits save immediately. Service **field** edits are **batched** into a `drafts` map and saved together via a sticky **Save all changes** bar (amber dot per edited row, `beforeunload` warns); adding/deleting a service writes immediately. The per-service add-on toggle/picker is gone (category-driven now).
- Customer `/book` guided flow (`BookingPage.jsx`): a guest's picks are `items: [{ mainId, addonIds }]`, `techs` keyed by **main id**. Menu shows mains only; tapping a main (new or already-picked) opens a **preview window** (`preview` state, `ServicePreviewModal`) — its photo, description and add-ons, chosen as a local draft — and nothing is added/changed in the cart until **Continue** (`confirmPreview`); closing/backdrop discards the draft. Editing an existing pick reopens the same window pre-filled, with a "Remove this service" option. Mains in the same `exclusiveGroup` as a pick are greyed (blocked before the window even opens). Payload = each main line immediately followed by its add-on lines on the main's tech. The preview window's add-ons are grouped under their own add-on category's name as the heading (`groupByCategory`), not dumped under one generic "Add-ons" label — matches the owner's `main_category_addons` setup (e.g. a "Nail Art" group and a separate "Length" group), since `addonIdsFor` in the API already orders the list by category then service.
- **Booking page look (core 1.43.0) matches My Appointments:** serif greeting (`book-heading`; the salon's Branding headline/welcome win, else "Book your visit" / "Welcome back, <name>"), wide-spaced section labels, a "Your visit" card for the picked services (Edit / remove), tinted pill chips (categories, techs, times), Add / Added pills on each service, a brand-colour "Your visit" summary on the time step, "Almost done" on details, and on the confirmation the same brand-colour card as My Appointments (`VisitHero` in `pages/book/VisitCard.jsx`, helpers `visitRows` / `downloadIcs` / `HERO_BTN` in `visitParts.js`) with Booking ID, Add to calendar, Directions and Manage. **Phones first** (1.43.1, checked at 360 / 390 px): the salon's welcome text folds to 2 lines (More) so services show on the first screen; the time step's visit card is one line per service + total (tap for lengths, prices, tax) so the dates and times fit above the Continue bar; tap targets ≥ 40 px (Edit, remove ×, tech chips). Keep new booking-page UI usable at 360 px wide. **Sideways rows have no scrollbars** (1.43.3): guests, categories, date strip and tech chips use `pages/book/ScrollRow.jsx` (`no-scrollbar` utility in `index.css`), which shows round ‹ › arrows only on the side where there is more to scroll; use it for any new sideways row (with `scroll-px-*` when the row snaps). **Signed-in clients (1.45.0):** the header shows only a round brand-colour circle with the client's initials (first + last name, 1.49.1; cached per device as `book_initials_v1` by `bookingApi` whenever `account-me` answers, cleared by `clearSession`; a person icon until then) and a green tick, no Manage booking link, linking to `/book/account`; signed out it stays Manage booking + Log in. `BookingPage` loads `account-me` once when a session exists (fills name/phone/email; `SIGNED_OUT` clears the session) and the last step becomes **Review & confirm** (`pages/book/ReviewCard.jsx`: `ReviewCard` = date, time · with <tech>, salon name · address, Change → time step, services, tax, total, "Nothing to pay now"; **Booking as** card with initials, phone · email, Edit (shows the inputs; also shown when the profile lacks a phone), "Not you? Sign out", Notes for the salon; the marketing tick only if they aren't opted in; `CreditsCard` "+N credits with this visit" = floor(subtotal / `loyalty.spend`) while loyalty is on). The booking itself is still matched to the client by name + phone/email, so editing the details to someone else's books for them.
- **Signed-out header = one "Manage booking" button (core 1.50.0):** no more separate Log in link. It opens `pages/book/ManageSheet.jsx` (bottom sheet on phones): **Continue with Google** (only when the salon has Google on; `BookShell` takes `googleEnabled`, else the sheet asks `config` once), **Continue with email** (-> `/book/account`), then "No account?" **Find your booking** = booking ID + the phone or email booked with -> `/book/manage?code=<ID>` with the contact in router state (never the URL). `lookup` takes an optional `contact` and, when sent, it must match the booking's phone/email or the answer is the same 404 as a wrong ID (counts toward the lookup limit). The button is hidden on `/book/account` and `/book/manage`. Apple sign-in is not built. Also 1.49.3: `googleAccountFor` no longer treats a failed account lookup (e.g. migration 046 missing) as "no account".
- **Send sign-up invite from a client profile (core 1.51.0):** owner only, shown on the client profile's Online account row when the client has an email and no account (`OnlineAccount` in `components/ClientProfile.jsx`). Confirm -> `db.clientMail('start')` + `('send')` with the default `INVITE_DEFAULTS` for just that client, so it is the same email, 30-day link, unsubscribe footer and server-side eligibility check as Clients -> Email clients (and shows in its send history). Fixing a wrong email first uses the existing Change email (front desk, only while there is no account). No migration, no API change.
- **Merge defaults to the verified account (core 1.51.1):** `MergeModal` in `pages/Clients.jsx` looks up each record's online account (`db.getClientAccount`, `db.getVerifiedClientIds`) and pre-selects as the kept record (and as the email source) the one with a verified account, else one with any account, else the first; both records get a green "Verified account" / blue "Online account" tag, and a warning shows when both have an account (`move_client_account` deletes the dropped record's account when the kept one has one). Picking a record by hand stops the default from overriding the choice.
- **Notes preview on the Clients list (core 1.51.2):** each client row (and the duplicates rows) shows one truncated line for **Staff notes** (`clients.notes`) and one for **Client notes** (`clients.client_notes`) under the contact line, plus a pink "★ Favourite: <techs>" line when favourite professionals are picked (`clients.preferred_tech_ids`, names from `db.getTechs`; core 1.51.3) (`NotePreview` in `pages/Clients.jsx`); the full text stays in the profile / Notes window.
- **Days not closed: badge, Today list, calendar dots (core 1.52.0):** pure `utils/closeStatus.mjs` (`closeStatus`, `summarizeStatus`, `closeStatus.test.mjs`): **red** = a PAST day (not today) with a non-voided slip and no `daily_closes` row; **yellow** = a closed day whose `variance_*` is not 0. Days with no sales are never flagged; only the last `CLOSE_LOOKBACK_DAYS` (60) are checked so imported / pre-app history never shows as missed. Data = `db.getCloseStatusData(from, to)` (paged slip dates + close rows) via `hooks/useCloseStatus.js` (refreshes every 5 min, on focus and on the `daily-close-changed` event the close page fires after saving). Shown as a **red count badge on the Daily close menu item** (`badgeRed` in `Layout.jsx`, front desk and up), a red **`UnclosedDays`** notice on Today and at the top of Daily close (each day = a link / button to that day), and `CloseCalendar.jsx`: the Daily close date now opens a month calendar with red / yellow dots and a legend. Front desk can only close today / yesterday (`canEdit` in `DailyClose.jsx`), so older red days are owner-only and the notice says so. **Large differences (core 1.54.0):** a closed day whose differences add up (all methods, ignoring + / -, `varianceSize`) to MORE than the owner's limit is **orange** (`large`, replaces yellow for that day): orange dot + legend in the calendar, an orange "Large differences at close" notice on Today and Daily close, and it counts in the red menu badge. Limit = `app_settings.close_variance_flag` ($, default 10, 0 = off; Admin → Settings → Salon & payments, saved with the Save bar; `varianceLimit` in `closeStatus.mjs`). No migration. Not included: yellow for appointments never checked out (those stay in Checkout -> In progress -> Previous days).
- **Professionals are picked on the Time step** (core 1.39.0; there is no separate Professionals step, `STEPS` = services → time → details → done). The progress bar's step names are tappable (1.49.2, `canGoTo` / `goToStep`): any earlier step, the time step once every guest has a service, Review & confirm once a time is confirmed (`planReady`); unreachable steps stay grey text. Solo: one chip row ("Any" + each tech qualified for every one of the guest's services, favourites first; `soloTechId` applies to every service in the visit). Groups: one compact chip row per guest's main service (`TechChips`, "You · <service>" / guest name), rendered via `DateTimePicker`'s `afterDates` between the date strip and the slot grid. Any change (`chooseSoloTech` / `setTech`) clears the slot and bumps `slotRefresh`, so the times reload live; a hint says a named professional shows only their times (so a client doesn't think the salon is full). Picking the same tech for two guests switches the group to "take turns" once (`findSharedTech`). No API change.
- **Service photos** (migration 037): `service_catalog.image_url`, any service (main or add-on). Owner uploads via Admin → Services (`ServicePhotoEditor`, immediate — not part of the batched draft, since upload is its own network action): `db.uploadServiceImage` resizes client-side (`utils/imageResize.mjs`, max 1280px long edge, JPEG ~0.82, 8MB source cap, jpg/png/webp only) and uploads to the public Storage bucket `service-images` (owner-only write via `app_is_owner()`, RLS; the bucket/policy setup in 037 only runs when a `storage` schema exists, so it's skipped harmlessly on non-Supabase test databases). On `/book`: the previewed main's photo shows directly in its window; an add-on's photo (if any) shows on click or hover via a small icon (`AddonPhotoPeek`), not as an always-visible thumbnail in the list. A fresh timestamped path is used on every upload, so a replaced photo is never shown stale from cache; the old file is left orphaned in storage (no cleanup job yet).
- Booking API (`api/_lib/booking.mjs`): `loadCatalog` reads categories + offerings + exclusions, derives `isAddon(s)` from the category, drops `hidden_online` categories, and `addonIdsFor(s)` = services in the categories its category offers, minus exclusions. Add-ons are included even without a `tech_services` row; `availability.mjs` `candidatesFor` makes an add-on line inherit the previous line's tech and skip the `tech_services` gate, so it's the same pro and contiguous. Staff calendar flow is unchanged (customer portal only).

## Importing from a previous booking system

- **Clients**: Clients → Import → "CRM client list" (`handleClientListImport` in `pages/Clients.jsx`). Skips clients already on file (same first + last name and phone or email).
- **Appointments**: Calendar → "Import from CRM" (owner only, `components/calendar/AppointmentImportModal.jsx`; parsing is pure in `utils/appointmentImport.mjs`). Wizard: techs (emoji stripped, link to existing or create, commission % required, station) → services (one price/length each, owner picks when CRM had several) → regular hours (earliest start–latest finish per weekday) + booking interval → clients (matched by name; same-name clients picked by owner; one shared "Walk-In" client) → double-bookings (stop and ask) → confirm. Saves what works and lists failures.
- Cancelled / no-show rows are skipped. Past bookings are saved `completed` with no slip (not in daily close or payroll). Each appointment keeps its exact price/time from the export; `appointments.import_refs` (migration 033) makes re-uploads skip rows already imported.
- **Add-on category detection during import:** a services-step sub-section ("Possible add-on categories — please confirm") flags any category whose name loosely contains "add" (`looksLikeAddonCategory()` in `utils/serviceOrder.mjs`) but doesn't exactly match "Add Ons"/"Addons" (`isAddonCategory()`, which auto-applies with no prompt) — e.g. "Nail Art Add-Ons", "Additional Services". Pre-checked as add-on; the owner can uncheck false positives. On import, `db.setCategoryAddonFlags(allCategoryNames, addonCatConfirm)` creates the category rows and applies the owner's explicit choice, which overrides the name guess either way.
- The yellow ⚠ "please check" notes are stored in `setup_review` (owner only), shown on Admin, Techs, Services, Shifts and Appointment settings (`components/SetupReview.jsx`, `hooks/useSetupReview.js`) until "Mark as checked".
- `nail_techs.station` = the tech's table/chair (tech profile).

## Salon data reset (two-party, operator tool)

- Wiping a salon's data needs **two parties** (migration 034). IT **arms** it from the Supabase SQL editor (`supabase/reset.sql` → `arm_salon_reset('<exact salon name>')`): the name must match `app_settings.salon_name` (guards against the wrong Supabase project), and it only inserts a pending `reset_requests` row — nothing is deleted. A salon **owner** then approves in Admin → Settings (`components/ResetRequestBanner.jsx`, owner-only), typing the salon name to enable it. Accept calls `run_approved_reset()` (SECURITY DEFINER, `app_is_owner()` gated) which truncates transactional data (slips, appointments, clients, payroll, daily close, gift cards, activity log, client accounts, rate limits) and keeps config (techs, services, settings, schedules, logins); the `reset_requests` row is marked `done` and survives as the record. Reject = `reject_reset()`.
- Each salon has its own Supabase DB, so a reset only ever hits the project it's run in — never core or another salon. Arming the wrong salon shows no banner in the intended salon (the owner's cue IT missed) and a rejectable one in the wrong salon.
- `arm_salon_reset` execute is revoked from `authenticated` (SQL-editor/operator only). The commented **total wipe** block in `reset.sql` is the IT-only, immediate, no-approval path for decommissioning (also name-guarded).

## Inactive staff

- Techs are never deleted (slips, payroll and reports point at them). Shown to the owner as **"Inactive"** (internally still `nail_techs.is_active = false`, `components/ArchiveTechDialog.jsx`, db helper `setTechArchived`) — on Admin → Nail Techs and the tech profile; blocked while they have upcoming pending/booked/arrived/started bookings. Switch back to active any time. The on-screen control is a `components/Switch.jsx` toggle, not an instant flip: switching it off opens the confirmation dialog (same safety check) before anything is written; switching it on calls `db.setTechArchived(id, false)` immediately since reactivating has nothing to confirm.
- Inactive techs are hidden from the calendar, slip form, booking, shifts and fair share, but: Calendar still shows their column (read-only, day and week view) on days/weeks they have bookings, and Payroll payslips still list them (all-payslips includes them only if they worked in the range). Their login is separate: remove it under Logins on Admin → Nail Techs.
- **An appointment can still be sitting on a tech when they go inactive** (the block only stops *new* archiving while upcoming bookings exist — one can slip through, e.g. same-day/just-completed at the time, or already existed before this check was added). These are never silently moved. Instead: `Calendar.jsx` flags each such live (pending/booked/arrived/started) appointment with an amber ⚠ on its calendar block and in `AppointmentDetails` ("This professional is now inactive — reassign this appointment"), and `allTechs` (active + inactive, built in `Calendar.jsx` and `AppointmentForm.jsx`) is used everywhere an *existing* assignment is looked up or edited — so the tech's name still shows instead of going blank, and `AppointmentForm`'s tech dropdown for that one line includes them (labelled "(Inactive)") so the owner can clearly see who's on it and drag/reassign it to someone active. The pick-list for a *brand-new* line always stays active-only (`techs`).

## Staff activity log (owner only)

- `activity_log` (migration 024) is written **only by DB triggers** on `appointments`, `appointment_items` (statement-level, logs re-saves as "rescheduled") and `slips`. RLS: owner can read; no insert/update/delete policies, so nobody can alter it through the API.
- Actor = `auth.uid()` → `user_profiles.name`; service-role calls (public booking API) show as "Client (online booking)".
- Flags: staff cancel/no-show after start or after arrival, staff delete of an appointment, price lowered after start, slip voided/deleted, slip cash or total lowered after saving. Failed saves (appointment deleted with no services within 10 min) leave no trace.
- Page: `/activity` (`pages/Activity.jsx`) — not in the nav; reached from Admin → Settings ("Staff Activity") or the End-of-day check link, behind AdminGuard.
- Migration 025 also logs single-day shift changes (`tech_shift_overrides`) as entity `shift`.

## Schedules

- Owner (Admin → Shifts, `/admin/shifts`) and front desk — receptionist/manager — ("Staff hours", `/staff-hours`, same page without the admin lock; tech-profile/time-off links owner-only): `pages/admin/Shifts.jsx` — "Regular hours" per tech (1-week pattern, repeats automatically; rotating patterns on the tech profile) + click a date for a one-day change. Shared day editor: `components/booking/EditDayModal.jsx` (warns about bookings outside the new hours).
- Techs: "My schedule" (`/my-schedule`, `pages/MySchedule.jsx`) — see their week + regular hours, change their own upcoming days only (not regular hours, not time off).
- **New-client tag** (core 1.27.0, migration 055): a pink "NEW" pill on the booking in the Calendar grid, next to the name in AppointmentDetails (with "First visit — welcome them!") and in Today's next appointments, visible to every role including techs. A client is new until a visit is **checked out**: no `completed` appointment and no non-voided slip (cancelled / no-show don't count, so a client with two bookings before their first visit shows NEW on both). Computed by RPC `clients_first_visit(uuid[])` (security definer, returns only ids, so techs — who can only read their own appointments/slips — still see it); `db.getNewClientIds` returns an empty set if 055 isn't run. Walk-ins with no client record can't be tagged. Not yet on the Checkout In-progress cards.
- **Bookings with nobody on duty** (core 1.20.0): hours are rules, so changing hours / adding time off / closing a date can leave an existing booking where its tech isn't working. Nothing moves it automatically; it is **flagged until staff move the booking or fix the hours** (no dismiss). Pure logic `utils/hoursProblems.mjs` (`itemIssue`, `findHoursProblems`, `newlyAffected`, `patternsAfterSave/End`, `describeProblems`; `hoursProblems.test.mjs`); kinds = `notWorking()` in `schedule.mjs` (`closed` / `time_off` / `dayOff` / `noHours`) + `outside` (works that day but the service isn't inside one shift). Only pending/booked services from today on, active techs only (inactive techs keep their own amber flag). `db.getHoursProblems()` loads upcoming live appointments (`appointment_items!inner`, today on) + `getShiftData` and returns `[{ appt, issues }]`. **Shown in:** the Calendar bell (turns red with a ⚠, problem bookings listed first in red with the reason; picking one opens that date + the appointment), a red outline + ⚠ on the booking block, a red line on the tech's service in AppointmentDetails, and a red banner on Today (links to the first one). **Warned before saving** (`lib/hoursWarning.js` `confirmHoursChange` → `db.hoursChangeImpact`, simulates the change, lists only bookings that would be NEWLY affected, native `confirm`): saving or clearing a tech's regular hours and adding time off (TechProfile), adding a closed date (Appointment settings). The one-day change dialog (`EditDayModal`) already warned. A failed check never blocks saving. Strings `hp_*` in `calendarTranslations.js`, `td_noStaff*` in `translations.js`.

- **No payment processing** — app records how payment was made, does not process cards

## Staff notification emails (migration 038)

- Owner-entered addresses (Admin → Settings → Notification Emails, `app_settings.notify_emails`, a JSON array, saved immediately — not batched with the rest of the form) each get an email whenever the **public booking API** (`api/_lib/booking.mjs`) makes, cancels, or reschedules a booking, or receives an online change request. Parsed/validated by `client/src/utils/notifyEmails.mjs` (`parseNotifyEmails`/`isValidEmail`), shared by the Admin UI and the server.
- **Scope: online/public booking actions only.** Staff-initiated changes made directly on the Calendar page go straight from the client to Supabase (no serverless function) and do **not** trigger these emails — only `book`/`cancel`/`reschedule`/`request-change` in `api/_lib/booking.mjs` do, via `notifyStaff()`.
- Sending uses one **shared Resend account and verified domain** across every salon's deployment (salons won't set up their own) — personalized per salon via the From display name (`salonName`) and a Reply-To of the client's own email, no per-salon domain setup needed. `api/_lib/email.mjs`'s `sendStaffNotification` calls Resend's HTTP API directly via `fetch` (no SDK dependency).
- Env vars (per salon, in that salon's Vercel project — see `NEW_SALON.md`): `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`. Neither set → sending is a silent no-op, feature is inert. **Security:** issue a separate, sending-scoped Resend API key per salon (same account) rather than reusing one key everywhere, so a compromised key only ever affects that one salon.
- Sending is best-effort and never blocks the triggering action: all errors are caught and logged inside `sendStaffNotification`, never thrown. **But every `notifyStaff` / `notifyClient` call must be `await`ed before the action returns**: Vercel freezes the function as soon as the response is sent, so a fire-and-forget email still in flight is silently lost (this is why online cancel emails never arrived before 2026-11). The recipient list always comes from this salon's own `app_settings` — never from request input — so the booking API can't be used as an open relay.

## Client confirmation emails (migration 039)

- Separate from staff notifications above: `book`/`cancel`/`reschedule` also email the **client themselves** (a confirmation, cancellation, or reschedule notice to `appt.customer_email`), gated by a dedicated owner toggle — Admin → Settings → Client Confirmation Emails (`LoyaltySwitch`-style instant toggle, `app_settings.client_emails_disabled`).
- **Off by default** (`client_emails_disabled` defaults to `'true'`; anything other than the literal string `'false'`, including the key not existing on an older DB, counts as off) — a salon never emails a client until the owner explicitly turns this on, even once Resend/the domain is fully configured. Staff notification emails are unaffected by this switch either way, so the owner can send themselves test staff emails to confirm Resend is wired up correctly before ever risking a client-facing send.
- `api/_lib/email.mjs`'s `sendClientEmail` (shares the same internal `sendEmail` as `sendStaffNotification`) uses the client's own email as `to` and the salon's first `notify_emails` address (if any) as `replyTo`, so a client's reply reaches the salon, not the shared platform sender. Gated in `api/_lib/booking.mjs` via `notifyClient()`.
- `request-change` does **not** get a client-facing email — nothing has changed yet at that point, the client already sees their own request acknowledged in the UI.

## Staff-initiated reschedule emails (`api/notify.mjs`)

- Dragging an appointment to a new time/tech on the Calendar (`Calendar.jsx`'s `handleEventDrop`) now asks for confirmation before saving — declining leaves it exactly where it was (nothing was written yet, so a `reload()` is enough to snap it back). Confirming saves the move as before (`db.moveAppointment`, still a direct Supabase write, same as always — unrelated to the public booking API).
- If the move saves **and** the appointment has a customer email on file, a second dialog always appears — regardless of whether client emails are on — so staff always see that a client email was in play for this action, never silently skipped:
  - **On:** "Email the client?" Yes/No; declining just leaves the move as a silent calendar change.
  - **Off:** an info-only note ("Client confirmation emails are currently turned off, so {name} was not emailed about this change") with a single OK to dismiss — no send option, since it can't send anyway. `ConfirmDialog` (`components/calendar/Dialogs.jsx`) takes an `infoOnly` flag for this: one button, no Cancel, a neutral info icon instead of the amber warning one.
  - This same on/off branching is the template for any future staff action that would otherwise silently skip a client email while the feature is off — surface the same info note there instead of skipping quietly.
- Sending itself needs a server-side call — Calendar writes go straight from the browser to Supabase with no serverless function in between, but actually sending email needs `RESEND_API_KEY`, which can never reach client code. `api/_lib/staffNotify.mjs` (`api/notify.mjs` on Vercel, mounted at `/api/notify` in `server/index.js` for local dev too) is a **staff-authenticated** endpoint — the client sends its own Supabase access token as a Bearer header (same pattern as `api/users.js`'s owner check, but any staff role here, not owner-only), verified via `auth.getUser()` + `user_profiles.role`. It reloads the appointment fresh from the DB, re-checks `client_emails_disabled` itself (never trusts the client's cached setting), and reuses `summarize`/`clientEmailBodyFor` (now exported from `api/_lib/booking.mjs`) to build the same-looking reschedule email a client-initiated reschedule would send.
- Staff-triggered client emails now cover **drag-to-reschedule, approve (pending → booked), decline, and cancel**, all through `Calendar.jsx` `offerClientEmail(appt, action, message)` (same on/off dialog branching) → `db.notifyClientOf(action, id)` → `api/notify` actions `reschedule` / `approve` / `cancel` / `decline` (kinds `rescheduled` / `confirmed` / `cancelled_salon` / `declined` in `clientEmail.mjs`). The endpoint re-reads the appointment's status and refuses (409, nothing sent) unless it matches the action (e.g. a cancel email only for a booking that really is cancelled). Other staff changes (arrived/started/no-show, price edits, deletes) still don't email the client.

## Starter menu (Admin → Services → "Start from a menu")

- `components/StarterMenuModal.jsx` + generic library `utils/starterMenu.mjs` (names, categories, descriptions ≤300 chars, lengths, pick-one groups, `STARTER_CATEGORIES` — **no prices**). Opens blank: owner types a price per row, edits names/descriptions if wanted; only rows with a price are created, and names already on file are skipped. It saves through the same `buildPlan`/`applyPlan` as the spreadsheet import below (categories + add-on rules, lengths, pick-one groups; Vietnamese names only when `db.hasNameVi()`). Photos are still added per service afterwards.
- The import wizards say "CRM" instead of a vendor name everywhere in the UI (Clients → Import → "CRM client list", Calendar → "Import from CRM"); the file formats parsed are still the Fresha exports.

- **Service menu template + import** (Admin → Services → Download template / Import; replaces the old 4-column sheet): pure, tested logic in `utils/serviceImport.mjs` (`buildTemplateSheets`, `parseServiceSheets`, `buildPlan`, `applyPlan` with an injected api; `npm test`), Excel file helpers in `utils/serviceTemplateFile.js`, preview window `components/ServiceImportModal.jsx`, strings `utils/serviceImportTranslations.js` (`si_*`, en + vi). The workbook = **How to use** + **Services** (Name, Category, Price, Length (min), Description, Vietnamese name, Pick-one group, Bookable online, Active, Quick prices; any column order, header synonyms) + optional **Categories** (Type = Main / Add-on / Add-on + main, Offers add-ons, Hidden online, Leave out these add-ons). Without a Categories sheet, add-on categories are worked out from names (`isAddonCategory` / `looksLikeAddonCategory`) and every main category offers every add-on category; the preview lets the owner change each new category's type before saving. Existing categories are left as is; services already on file (same name + category) are skipped, so re-uploading is safe; rows without a price are skipped (type 0 = ask price). The "Vietnamese name" column is ignored here: `name_vi` exists only in the walk-in repo's database (`db.hasNameVi()` is false on core, no migration). **Export** (Admin → Services → Export services): `buildExportSheets` writes the saved menu (all services incl. inactive, plus category types, offered add-ons, hidden-online and left-out add-ons, in menu order) in the same 3-sheet layout as the template, as `service_menu_backup_<date>.xlsx`, so a backup can be imported again (into a fresh database it restores everything; into the same one it skips what exists). A main that offers no add-ons exports a blank "Offers add-ons", which Import reads as "all". The same files are shared with the walk-in repo, so keep `serviceImport.mjs` free of Excel/database imports.

## Nail Techs page (staff + logins in one place)

- Admin → **Nail Techs** (`/admin/techs`) renders `pages/StaffSettings.jsx` with `section="techs"`: tech list (add/edit name + commission, Inactive switch). Staff **Logins** (create, role/tech link, password reset, remove) are on their own page, Admin → **Logins & Security** (`/admin/logins`, same component with `section="logins"`, owner only); Staff Activity role-change rows link there. The old separate `pages/admin/Techs.jsx` and the top-nav "Staff" item are gone; `/staff-settings` redirects to `/admin/techs`.
- **Tech photos** (migration 042, `nail_techs.photo_url`): click the round avatar on Admin → Nail Techs (`TechPhoto` in `StaffSettings.jsx`, saves at once; × on hover removes). `db.uploadTechPhoto` resizes to 600px and stores in the public `service-images` bucket under `techs/<id>/` (owner-only write, 037). The booking API sends `photoUrl` (https only) per tech; `/book` shows it on the professional cards, the solo tech chips and the favourites picker (`pages/book/TechAvatar.jsx`, initial on calendar colour when none). `loadCatalog` selects `nail_techs.*` so older DBs without 042 still work.
- **Staff logins by email invite** (migration 043, `staff_invites`): Admin → Logins & Security → Add login offers **Email invite (recommended)** or **Set a password myself** (the old way, kept for staff with no email; shows a warning). Invite = owner enters name, email, role, optional tech link → `api/staff-invite.mjs` → `api/_lib/staffInvite.mjs` (owner actions `status`/`list`/`create`/`resend`/`revoke`, Bearer + owner check; public actions `info`/`accept`, rate limited via `booking_rate_hits`) → Resend email with a `/join?t=<token>` link (`pages/StaffJoin.jsx`, public route, 7 days, one use, only a SHA-256 stored). The invitee chooses their own password (8+, `weakPasswordReason`); only then the auth user + `user_profiles` + tech link are created (invite is claimed first so double clicks can't make two logins; failures roll back), then they're signed in. One live invite per address; an email that already has a login is refused; a failed send leaves no invite. Pending invites (Resend / Cancel invite) list above the logins. Owner invites are flagged in the activity log when accepted. Needs the Resend env vars (same as client emails); without them or 043 the invite option is greyed out and the password option still works. `api/users.js` (password create, resets, roles) is unchanged.
- **Staff password reset is owner-triggered only** (migration 044, `staff_reset_links`): Logins & Security → key icon on someone else's row → **Send reset link** (`send-reset` in `api/_lib/staffInvite.mjs`) emails a one-time link, valid 1 hour, to the address the login already has → `/reset?t=` (same `pages/StaffJoin.jsx` with `reset`) → they choose a new password (8+, weak ones refused; link claimed first, only the newest link works, max 3 links per person per hour, failed send leaves nothing). The owner never sees or hands over a password. "No email? Set a password myself" (the old typed-password form) stays under it. **There is deliberately no public "Forgot password" form for staff** (no enumeration/spam surface). An owner who forgets their own password needs another owner to send the link, or IT to set it in Supabase → Authentication → Users. Existing sessions on the old password are not signed out by a reset. Clients still have no self-service reset (staff use "Reset login" on the client profile).
- **Deactivate / reactivate a login** (core 1.26.0, migration 054, `user_profiles.is_active`): Admin → Logins & Security → Access → "Login status" (not on your own row). `api/users.js` PATCH `{ userId, active }` sets `is_active`, bans/unbans the user at Supabase Auth (`ban_duration` 876000h / none) and logs `login_deactivated` / `login_reactivated`; the last active owner can't be deactivated. In the database `app_role()` returns `'inactive'` (and `app_tech_id()` null) for an inactive login, so no policy lets an already-open session do anything; `AuthContext` also signs them out. Role, tech link and history are kept (the trash button still deletes for good). Needs 054, otherwise the API says to run it.
- Each tech has a **Services & hours** button (and the name link) → `/admin/techs/:id` (`TechProfile.jsx`): which services they do (`tech_services`), regular hours/rotations, time off.

## Booking address (book.<salon domain>)

- `utils/bookingHost.js` `isBookingHost()`: any hostname starting with `book.` (plus optional `VITE_BOOKING_HOSTS`, comma-separated). On such a host, `ProtectedRoute` sends **signed-out** visitors of any staff page (including `/`) to `/book` instead of `/login`; the staff login is only reached by typing `/login`. Signed-in staff use the app as normal. Other hosts (e.g. `.vercel.app`) are unchanged.
- Setting up a salon's domain: Vercel project → Domains → add `book.<domain>` → one CNAME at whoever runs the domain's DNS (registrar, Netlify, cPanel…) → Supabase Auth URL Configuration: Site URL + Redirect URL = `https://book.<domain>`.

## Client email design (HTML) & email details

- Client emails (confirmed / request received / rescheduled / cancelled) are built by `api/_lib/clientEmail.mjs` `buildClientEmail()` — **HTML + plain-text** pair, used by both `api/_lib/booking.mjs` (`notifyClient`) and `api/_lib/staffNotify.mjs`. **Phone-first card layout (core 1.46.0)** matching the booking confirmation page, in the salon's brand colour (`salon.brandColor` → `brandPalette`): main card = salon eyebrow, serif heading ("See you Thursday, Kenzie!" for confirmed/rescheduled, "Request received, Kenzie", else the old headings), date · time, services joined with "+" and ", with <tech>", address · Directions, Booking ID box, **Add to calendar** (dark pill → `GET /api/booking?ics=<manage token>`, `icsFile` in booking.mjs, one-event .ics) + **Manage booking**, small print "Total … paid at the salon. Free to cancel … up to N hours before." Then, only on booking emails for a client **without an online account** while loyalty is on and the visit earns ≥1 credit (`claimFor` in booking.mjs), a brand-colour **"Your credits are waiting · +N credits · Claim my credits"** card (worded "Earn … credits are added when you pay, based on your final bill", since the real number is worked out at checkout; also on owner-approved and rescheduled emails, online or staff, via `claimFor` exported from booking.mjs and used by `staffNotify.mjs`) → `/book/claim?t=<manage token>&code=<booking ID>` (+ the reward-goal line); the owner's **More info** card; "Before your visit: Running late? Call us at <phone>" when a phone is set (**Salon phone** `app_settings.salon_phone`, Settings → Salon & payments, saved with the email details; falls back to `legal_contact_phone`; also in booking config `phone`, shown on the guest confirmation and the "booking not available" screen); footer = logo, salon · address, "You're getting this because you booked an appointment." Cancellations show only the main card without buttons. Email-safe: tables + inline styles, everything escaped, links http(s) only (`safeUrl`).
- **Claim page** `/book/claim` (`pages/book/ClaimCredits.jsx`, booking API `claim-info` {token, code} → first name, email, date, `hasAccount`, credits + goal text, `googleEnabled`): "+N / Claim your credits, <name>", email shown, create a password (`account-create`, same proof as after booking) → My Appointments, or **Continue with Google** (`GoogleButton` with token + code, attaches to that booking's client). Already has an account → Log in. Offers-by-email tick (unticked). No Apple sign-in yet. **30-day limit (1.47.0):** `claimable(appt)` in booking.mjs: a booking can create an account (`account-create`, the Google booking attach, `claim-info` `expired`) only until 30 days after its visit and never once cancelled / no-show, so an old forwarded email can't be used later; the page then says the link expired.
- **Guest confirmation screen (core 1.46.0)**: someone who booked while signed out sees `pages/book/GuestDone.jsx` (check mark, "You're booked!", "We've emailed…" only when the book response says `emailed`, visit card with Directions / Booking ID + Copy / Add to calendar / Manage booking, the **save to a free account** card (brand header "+N credits with this visit" from config `loyalty.spend` while loyalty is on, **Save with Google**, inline password + Save = `QuickAccountForm` (offers tick unless they ticked it while booking; "We emailed you a 6-digit code" when verification emails are on), "Not now"), Your services with tax and "Total, paid at the salon", cancel policy + Book another). The header on the done step shows only **Log in** (`BookShell simpleNav`). Signed-in bookers keep the `VisitHero` confirmation. A signed-out booker whose client already has an online account (book response `hasAccount`) gets a "You already have an online account · Log in" card instead of the sign-up card (1.47.1).
- Owner sets it up in Admin → Settings → Client Confirmation Emails → **Set up email details** (saved immediately, own button): `app_settings.salon_address` (shown, links to the map), `salon_maps_url` (Google Maps share link; optional — falls back to a maps search of the address), `client_email_extra` (More info, rich text), `salon_website_url` + `salon_website_label` (footer: with a logo, the logo itself links to the website and no text link is shown; without a logo, the label is the link, falling back to the bare address), `salon_logo_url` (footer logo — uploaded immediately by `db.uploadSalonLogo`: max 600px, PNG keeps transparency via `resizeImageForUpload(file, { maxDim, keepTransparency })`, stored in the public `service-images` bucket under `branding/`). Directions = `google.com/maps/dir/?api=1&destination=<address>` (opens the Maps app on phones). No migration (key/value settings).
- **Manage booking link** = `<site>/book/manage?code=<booking ID>`; `ManageBooking.jsx` reads `?code` and looks it up automatically (same access as typing the ID — the ID is already in the email). `<site>` = `siteBaseUrl(req)`: the request's Host header (only domains attached to the Vercel project), never the caller's Origin; `PUBLIC_SITE_URL` env overrides.
- **More info rich text**: `components/RichTextEditor.jsx` (contentEditable + toolbar: bold, italic, underline, text size Small/Normal/Large/Extra large; Enter = new paragraph; paste = plain text). Stored format is tiny — `<p> <br> <strong> <em> <u> <span data-size="sm|lg|xl">` — and `utils/richText.mjs` `sanitizeRich()` (shared, pure) strips everything else on save and again when building the email; `richToEmailHtml` / `richToText` render it.

## Per-email on/off switches

- `client/src/utils/emailPrefs.mjs` (shared, pure): `EMAIL_TYPES` — owner: `staff_book`, `staff_cancel`, `staff_reschedule`, `staff_change`; client: `client_confirm` (confirmed / request received / staff approve), `client_reschedule` (online or staff drag), `client_cancel` (client cancelled online), `client_salon_cancel` (staff cancel or decline). Stored as JSON in `app_settings.email_prefs`; **default OFF** — only an explicit `true` sends (missing key / no setting = off), so a salon never emails anyone by accident; after this shipped, existing salons had to switch on each email they want, owner notifications included. No migration.
- They sit *under* the master switches: client types still need Client Confirmation Emails on; owner types still need a Notification Emails address. Admin → Settings → Client Confirmation Emails → "Which emails to send" (each `Switch` saves immediately).
- Enforced server-side: `notifyStaff(settings, type, …)` / `notifyClient(settings, type, email, …)` in `api/_lib/booking.mjs`, and `api/_lib/staffNotify.mjs` via `STAFF_ACTION_EMAIL` (returns `{ sent: false, reason: 'type_off' }`). The Calendar shows an info note ("This type of client email is turned off in Settings…") instead of the Send/Don't send prompt when that type is off.

## Branding (Admin → Branding, `/admin/branding`)

- Each salon sets its own look **in its own database** (no code in salon repos, so Core update never conflicts): `app_settings` keys `brand_color` (hex, '' = default pink), `brand_font` (an id from `BRAND_FONTS`, '' = system font), `brand_staff` ('false' = booking site only), `book_headline` / `book_welcome` / `book_footer`. The logo is the existing `salon_logo_url` (shared with client emails). No migration.
- **How the colour works:** the whole app uses Tailwind's **pink** scale as its brand colour, and Tailwind v4 compiles every utility to `var(--color-pink-N)`. `utils/branding.mjs` (pure, shared with the API) turns one hex into a 50–950 scale (`brandPalette`; shade 600 = the brand colour, darkened by lightness only if white text on it would fall below 4.5:1) and `utils/applyBranding.js` sets those variables + `--brand-font` (read by `body` in `index.css`) on `<html>`. **Keep using `pink-*` for anything that should follow the salon's colour; red/green/amber stay fixed for status.** Don't hard-code brand hex values in components.
- Applied by `Layout.jsx` (staff app, when `brand_staff` isn't 'false'; reloads on `BRAND_EVENT`) and `BookShell.jsx` (booking pages, from the booking API's `config.brand`, sent even when booking is off). The last brand per surface is cached in `localStorage` (`brand_cache_staff` / `brand_cache_book`) and painted in `main.jsx` before React loads (no pink flash). Booking pages show the logo in the header, `headline`/`welcome` on the first step and `footer` at the bottom.
- **Booking page style** (booking pages only — never the staff app): keys `book_style` (`classic` | `editorial` | `elegant` | `pastel` | `bold`), `book_heading_font` (any `HEADING_FONTS` id, incl. display-only fonts), `book_button` (`brand` | `black` | `outline`), `book_shape` (`pill` | `rounded` | `square`), `book_bg` (hex), `book_glow` (JSON array ≤3 hex), `book_accent` (hex, gradient for `*starred*` headline words), `book_topbar` (text; phone numbers tappable), `book_logo_big`. `BOOK_STYLES[].make(color, site)` builds a look from the brand colour + website-reader findings. Applied through `bookThemeProps()` on the `.book-themed` wrapper (BookShell + the Branding preview/tiles) and the `.book-themed` rules in `index.css`: corners by overriding Tailwind's `--radius-*` variables, main buttons = any `button`/`a`/`.book-btn` with `bg-pink-600` (keep using that class for primary booking buttons), titles = `h1` / `.book-heading`, sticky bars = `.book-sticky`. Shared pieces in `pages/book/BookTheme.jsx` (`BookGlow`, `BookTopBar`, `AccentText`). The whole public brand is cached per device (`cachedBrand('book')`) so the style shows before config loads.
- **"Get my website's look"**: `api/site-look.mjs` → `api/_lib/siteLook.mjs` (also mounted in `server/index.js`), **owner-only**. Fetches the salon's site + up to 5 stylesheets and suggests colours (theme-color, "primary/brand/accent" CSS variables, background colours; greys skipped, near-duplicates merged), fonts (matched to our list or the closest style via `matchFont`), logo candidates and title/description, plus a **closest booking page style** (`detectStyle`: button shape/colour from button CSS rules and Tailwind classes on links/buttons, heading font from h1/h2 rules or a serif-next-to-sans guess, page background, glow hints). The Branding page applies the site's main colour, text font and that style to the draft automatically; nothing is saved until the owner presses Save. Logos are copied via the `image` action and re-uploaded with `db.uploadSalonLogo` (SVG/GIF rasterised to PNG in the browser). **SSRF guards (keep them):** http/https on ports 80/443 only, no credentials in URLs, every resolved address must be public (checked inside the socket's DNS lookup, so no DNS-rebinding gap; IP literals checked too), redirects re-checked by hand (max 4), size caps and timeouts.

## Privacy Policy & Terms (booking pages)

- `/book/privacy` + `/book/terms` (`pages/book/LegalPage.jsx`, rendered by `components/LegalDocument.jsx`), linked in the `BookShell` footer on every booking page and in an "By booking, you agree to…" line under Book appointment. Content comes from the booking API action `legal` (works even when booking is off).
- Text is built by `utils/legal.mjs` (pure, shared with the API) from what the app actually does + the salon's settings: name, `salon_address`, cancel cutoff, approval threshold, and a Google Analytics paragraph only while `gtm_id` is set. **If the app starts collecting/sharing something new, update the wording there and bump `LEGAL_TEMPLATE_DATE`.**
- Owner page Settings → **Privacy & terms** (`/admin/legal`, `pages/admin/LegalSettings.jsx`, Save bar): `legal_contact_email` / `legal_contact_phone`, optional extra section per document (`legal_privacy_extra`, `legal_terms_extra` = "Salon policies"), or replace a document entirely (`legal_*_custom`). Rich text = `utils/richText.mjs` format, sanitized again when rendered. Saving sets `legal_updated` ("Last updated" = later of that and the template date). No migration.

## Emailing clients: promotions, account invites, unsubscribe (migration 041)

- Owner page **Clients → Email clients** (`/clients/email`, `pages/ClientEmail.jsx`, a tab in `ClientTabs`). **Main:** promotions/news to clients with `clients.marketing_opt_in = true` (express consent only, CASL), filters: search, has online account, last visit; everyone matching is ticked unless unticked; "Send me a test" (owner's login email); confirm → sent in batches of 100 with progress, resumable. **Secondary (collapsed):** "Invite clients to create an online account", for CRM-imported clients (email, no `client_accounts` row, never unsubscribed; "only not invited yet" uses `clients.account_invited_at`). Send history = `email_campaigns` (owner-read only; written only by the server).
- Server: `api/client-mail.mjs` → `api/_lib/clientMail.mjs` (owner-only Bearer check, mounted in `server/index.js`). Actions `status`, `test`, `start` (saves the message), `send` (≤100 ids; message re-read from the saved record). **Every recipient is re-checked in the DB** (opted in / has email / no account / not unsubscribed, one email per address), so the page can't widen the audience. Needs Resend env + `salon_address` (CASL: name, address, contact and unsubscribe in every email). Emails built by `api/_lib/marketingEmail.mjs` (pure; `{first name}`/`{salon}` placeholders, brand colour button, CASL footer) and sent with `sendEmailBatch` (Resend `/emails/batch`, reports failure unlike the notification helpers).
- **Unsubscribe**: per-client token in `client_marketing_tokens` (RLS on, no policies: staff can't read). Link → `/book/unsubscribe?t=` (`pages/book/Unsubscribe.jsx`, button press required because mail scanners open links; resubscribe offered) + `List-Unsubscribe` / `List-Unsubscribe-Post` headers → one-click `POST /api/booking?unsubscribe=<token>` (handled at the top of `createBookingHandler`). Sets `marketing_consent_source = 'unsubscribe'`.
- **Invites**: `client_invites` stores only SHA-256 of the emailed token, 30 days (`INVITE_DAYS`), one use. Link → `/book/join?t=` (`pages/book/JoinAccount.jsx`) → booking API `invite-info` / `account-join` (login = the invited email).
- **Opt-in checkbox** (`MarketingCheckbox` in `pages/book/AccountForms.jsx`, always unticked, names the salon, says you can unsubscribe): booking form details step (`book` → `marketingOptIn`), create-account forms (`account-create`, `account-join`). Ticking only ever opts in (`setMarketing` in `api/_lib/booking.mjs`, records time + source); unticked never withdraws. Pure audience rules shared by page and server tests: `utils/clientMail.mjs`.

## Booking conversion tracking (Google Tag Manager)

- Per salon, optional: Settings → Online booking → **Tracking (Google Analytics)** stores `app_settings.gtm_id` (validated by `normalizeGtmId` in `utils/tracking.mjs`; '' = off), saved with the page's Save bar. The section has a "How it works" box with the event spec + setup/test steps to hand to the salon's marketing person. No migration.
- The booking API's `config` returns `tracking: { gtmId, currency }`; `BookShell` (prop `gtmId`) loads GTM via `pages/book/gtm.js` **on booking pages only**. The staff app must never run GTM (it shows client details): `Layout.jsx` reloads the page if `window.__bookGtm` is set (staff opened /book in the same tab, then came back).
- `booking_complete` is pushed by `pushBookingComplete()` in `BookingPage.submit` **only after** `bookingApi('book')` succeeds, once per booking ID (sessionStorage `booked_<code>`): `{ booking_id: <booking code>, service: names joined ", ", value: pre-tax subtotal (TBD = 0), currency }`. **Never add personal info** (name/email/phone/notes) to it.
- `ProtectedRoute` keeps the query string when sending booking-host visitors to `/book`, so `?utm_…` tags survive.

## Staff app navigation & shared UI patterns

- **Left sidebar** (`components/Layout.jsx`, md+ = desktop/iPad; phones get the same groups in the slide-down menu): **Daily** (Today, Calendar, My schedule, New slip, Transactions, Daily close, Staff hours, Clients / Loyalty), **Business** (Reports, Payroll), **Settings** (owner: Salon & payments `/admin/settings`, Services, Nail techs, Online booking `/admin/appointments`, Emails `/admin/emails`, Loyalty `/admin/loyalty`, Logins & Security `/admin/logins`, Activity log `/activity`). Items carry the ⚠ setup-review mark for their area. The sidebar can collapse to icons (remembered per device, `localStorage.sidebar_collapsed`); its width is exposed as the CSS variable `--app-sidebar-w` so fixed bottom bars (SaveBar) start after it. The old Admin tile grid and the "← Admin" back links are gone — add new settings pages to the sidebar's Settings group.
- **Settings is split by topic** — `pages/admin/Settings.jsx` takes `section`: `salon` (salon name, tax, till float, currency, card surcharge, cash discount, discount presets, data-reset request banner, setup checklist), `emails` (notification addresses, client emails, which emails, email details), `loyalty` (switch, rules, reset credits). Same component, shared Save bar.
- **Online booking page** (`/admin/appointments`): links to the booking page, booking rules, closed dates, a pointer to Services and one to Emails (the old disabled "email confirmations" switch is gone).

- **Home = Today** (`pages/Today.jsx`, `/today`, receptionist+): quick actions (New slip, Calendar, Clients, Daily close), booking alerts + late check-ins, counts (coming up / in the chair / done), sales so far (manager+ only), next appointments, close status; owner also sees the setup checklist while unfinished. `/` redirects front desk to `/today`, techs to `/slips` (`HomeRedirect` in `App.jsx`); the salon name in the header links to `/`.
- **Grouped nav items** (`navActive(to, also)` in `Layout.jsx`): one **Reports** item; Sales / Bookings / Close history / Slip report are tabs (`ReportTabs` in `components/SectionTabs.jsx`, built on `components/PageTabs.jsx`; Reports reads `?tab=sales|bookings`). For the owner, **Loyalty is a tab on Clients** (`ClientTabs`, only while loyalty is on); receptionists and managers keep their Loyalty nav item (nail techs don't, and `/referrals` needs receptionist or higher). **Staff hours** (`/staff-hours`) is the one schedules page — `/admin/shifts` redirects to it and the Admin tile points there.
- **Setup checklist** (`components/SetupChecklist.jsx`, on Admin → Settings and the owner's Today): essentials (salon name + tax, services, techs, everyone's regular hours, every bookable main service has a tech, at least one staff login besides the owner) and optional steps (online booking, notification email, email address/logo, client import), all ticked automatically from data via `db.getSetupStatus()` (read-only; unknown counts come back null, never 0). The CRM-import "please check" notes (`setup_review`) are listed in it with links (the per-page yellow banners still exist). "Hide" = `app_settings.setup_checklist_hidden`.
- **Toasts** (`components/Toast.jsx`: `toast(msg, 'ok'|'error')`, `<Toaster />` mounted in Layout): use for anything that saves instantly (switches, uploads, pop-ups, add/delete, reorders). Pages with a Save bar show their own status instead.
- **Drag to reorder** (`components/DragSort.jsx`: `useDragSort`, `DragHandle`, `OrderArrows`, `moveItem`) — grip handle + up/down arrows as the accessible alternative. Used for **Nail Techs order** (= `nail_techs.sort_order`: calendar columns, Staff hours, booking list; saves immediately + toast; new techs go to the end) and **discount presets** (`discount_presets.sort_order`). Services has its own drag code (categories + services, batched into the Save bar).
- **Bulk edit on Services** ("Select several"): tick services (or a whole category) → set / change price by $ or % (custom-price services skipped for +$/+%), length, move to category, bookable online / active on-off — all become drafts saved with the Save bar; "Who does them" replaces the tech list for every ticked service immediately.
- **Contextual links**: Services → booking page preview, Booking rules, Nail techs; Appointment Settings → booking page preview; Tech profile → Staff hours, Logins, Services; Nail Techs rows show "Has a login / No login — add one"; Logins rows link the linked tech's profile.
- **Plain-language labels**: prefer wording an owner would say ("Can't be combined with", "Time between clients", "Bookable online", "Ask me to approve bookings over") over technical terms; add a one-line hint wherever a setting changes what clients see online.


## Flexible "Any professional" bookings (core 1.32.0, migration 058, owner switch OFF by default)

- Owner switch `app_settings.flexible_any` (Admin → Online booking → rules, "Any professional = any free tech"). Off = exactly the old behaviour (Any picks one tech and the booking stays with them).
- On: an "Any" booking holds a **time slot, not a person**. Its `appointment_items` get `flexible = true` (online: every line the client left on Any; staff: the per-line "Any tech (can be moved)" tick in the appointment form, exclusive with "requested"). The tech shown is provisional; the calendar/details show an indigo **ANY** tag while the booking is booked/pending. **Locked once the visit is checked in** (arrived/started/…), so only booked/pending flexible items ever move.
- Engine = pure `client/src/utils/flexMove.mjs` (`relocate`, `planMoves`, `tightness`; `flexMove.test.mjs`) wired into `availability.mjs` (`buildDay({ flex })`, `techFree`: a flexible booking in the way does not block if a qualified, on-shift, free tech can take it — a guest's services on one tech move together; `summarizeDays` tags busy entries with `flex`). A client asking for a specific tech therefore still sees/gets a slot a flexible booking is holding; the flexible booking moves to the snuggest free tech (least commission breaks ties). New "Any" bookings are **packed**: techs nobody must be moved for first, then the snuggest fit (idle minutes around the booking, in 15-minute steps), then least commission (user's choice: packing first, fairness as tie-break; wait-time mode keeps its turn order). It only moves when needed — there is no global re-pack of the day.
- Server: `planAt` returns the assignment with `.moves`; `book` / `reschedule` call `applyMoves` (updates `appointment_items.tech_id`, writes an activity-log row `entity appointment`, action `tech_moved`, actor "Any-professional engine") before inserting; `insertItems` retries without `flexible` if 058 isn't run. Staff path: `db.js` `insertApptItems` → on an overlap error `makeRoomForItems` plans/applies the same moves (via `buildFairDay`, `getDayLoad().flexAny/cleanup`) and retries once; dragging a flexible booking to another tech by hand makes it fixed.
- **Silent**: no client email and no staff alert on a move. `summarize` shows flexible lines as "Any professional" to clients and in client emails; the staff notification email says "Any professional (no tech assigned; can go to any free tech)" — no tech name in any email (the client confirmation email also drops the "with <tech>" line for flexible services and opens "Thanks for booking with <salon>! Your appointment is confirmed…", `clientEmail.mjs`); the booking preview (`plan`) also shows "Any professional".
- **Checkout "Book a time" has an Any button** (walk-in 0.19.0, core 1.32.1; only when `flexible_any` is on): `SlotsStep` `any`/`onAny` → `guestsFromCart({ any: true })` offers the times any free tech fits; `commitBook` → `assignAny` (`utils/bookLater.mjs`, packing-first `assignAt`) picks the techs and saves the items `flexible: true` (staff-made, so the calendar tags them ANY and the engine may move them). Cart lines keep their original techs only to group the services.
- Not built: moves are not re-packed after cancellations; groups of several guests starting together are checked line by line (a rare race can still end in "just taken").

## Calendar drag moves the whole visit (core 1.32.3)

- Dragging one service block (`handleEventDrop`, `Calendar.jsx`) moves every service of that guest (same `guest_index`) by the same amount of time; the ones with the dragged tech go to the new tech, a guest's services with other techs keep their tech. Other guests of a group booking stay put. Flexible (ANY) items become fixed only when their tech actually changes.

- **Booking only for guests (core 1.55.0):** on `/book` the "Myself" chip has an X once there is another guest (`selfIn` state in `BookingPage.jsx`, kept in the resume draft); an "Add myself" chip brings it back. Without Myself the first guest is item guest 0 and carries their typed name (default "Guest 1") in `appointment_items.guest_name` (the API now stores it for guest 0 too, `summarize` and the staff details show `guest_name || customer_name`); the booker's contact details still go on the appointment. Continue on the services step stays pressable once there is more than one person; if anyone has no services it shows the red message "Please add services for everyone or remove all other guests" (`FooterBar` `error`) and only goes on when everyone has one. No migration.

- **Account settings shows the details on file + birthday (core 1.56.0, migration 066):** My Appointments → Account settings starts with **Your details** (`YourDetails` in `MyAppointments.jsx`): name, email, phone (read-only; staff change name/phone, email has Change email) and **Birthday**, which the client sets with month + day selects (no year). Stored as `clients.birthday` text `MM-DD` (066, check constraint), via `account-update` `birthday` (`""` removes; Feb 29 allowed; if 066 isn't run the API answers that it can't be saved yet); `profileOf` returns it; staff see it on the client profile. Not used for any email yet.

- **One confirmation card (core 1.57.0):** after booking, signed-in and guest bookers both see `pages/book/ConfirmationCard.jsx`: brand header (✓ You're booked / waiting for the salon, date, time · length · guests), the schedule per guest ("You" or the guest's name), total with tax, Add to calendar / Directions / Manage, and a strip with "+N credits after your visit" + booking ID. It replaces the old three cards (hero, BookingSummary, credits; guest: visit, services, ID). The account-save offer, "already have an account" note and Book another stay below it. `VisitHero` is no longer used on /book.

- **Spending loyalty credits at checkout (core 1.58.0, walk-in 0.25.0):** Pay screen (`PayScreen.jsx`) shows **Use loyalty credits (N available)** while loyalty is on, the sale has a known client with credits and nothing is paid yet → a keypad step where staff TYPE how many credits (whole numbers; `maxCreditsFor`/`creditsWorth` in `checkoutPay.mjs`: capped by the balance and by the pre-tax bill, `loyalty_credit_value` $ each, so 1 credit = $0.05 works). It is an extra pre-tax discount; the slip stores `referral_credits_used` / `referral_discount_amount` (`discount_amount` stays the staff discount), `db.redeemReferralCredits` runs after the slip is saved, and `undoCheckoutSale` gives them back. The classic slip form's + / − is now a number box with Max.

- **Client emails match the one-card booking pages (core 1.59.0):** `buildClientEmail` now sends the heading + intro, then ONE card like `ConfirmationCard`: brand header (salon, badge ✓ You're booked / Waiting / Rescheduled / Cancelled, date, time · min · guests), schedule per guest (time + length, services with prices, "with <tech>"), total with tax and "pay at the salon", Add to calendar / Directions / Manage buttons, cancel-policy line and a tinted Booking ID strip (cancelled / declined emails show just the header). The claim card is the short save card ("Don't leave credits behind / Claim N credits", black button; the progress bar is gone). Text version unchanged.

- **Calendar slot -> big-button booking overlay (core 1.60.0, walk-in 0.26.0, no migration):** with the walk-in checkout switch on, Calendar slot menu -> **New appointment** opens `pages/Checkout.jsx` as a full-screen overlay in slot mode (`<Checkout slot={{date,startMin,techId}} onClose onBooked />`): empty cart not saved to sessionStorage, no In progress / Undo / Pay / Discount; the clicked tech is used automatically when they can do the service (else the normal tech list); the green **Book appointment** button (`CartPanel bookSlot`) reuses `pressStart` (name/phone prompts, busy/not-working warning) -> `startService`/`commitStart`, which create a `booked` staff appointment at the slot instead of a started walk-in, then Calendar opens its details. The old form stays as **Detailed form** in the slot menu; with the switch off nothing changes. **Calendar pick (core 1.61.0, walk-in 0.27.0):** the checkout's tech list has a **Pick on the calendar** tile (walk-in checkout only, not in slot mode, when appointments are on): `<Calendar pick={{ serviceIds, onPick, onClose }} />` in a portal overlay shows only techs who can do the service (same "no rows = can do everything" rule), nothing else opens, and one slot click sets the tech + time (`pickFromCalendar` -> `addToCart` + `askBook` -> the usual Book it? window / `commitBook`). The free-times list (Book a time) stays as is.

- **Name and email typing (core 1.63.0):** `utils/textCase.mjs` (`nameCase`: first letter of each word capital, the rest small, also after - ' .; `emailCase`: all small; neither trims; `textCase.test.mjs`) is applied live in `onChange` on every PERSON name box (client, guest, customer, tech and login names: staff forms, checkout Name/Phone steps, slip form, walk-in, /book, Manage booking) and every email box (staff forms, Login, /book, account forms, notification and legal emails). Salon, service, category and preset names are left as typed. The booking API also stores a NEW client tidy (`findOrCreateClient`). Existing records are not rewritten. Any new person-name or email input should use these helpers.

- **Skip on name / phone (core 1.64.0, walk-in 0.28.0, no migration):** `app_settings.checkout_allow_skip` (Admin → Checkout, instant switch, default ON = only the literal `'false'` turns it off). Off: `pressStart` (Start service, Book appointment, Book a time) skips the "Add the customer's name?" / phone popups and opens the Name then Phone screen directly with no Skip button; staff whose customer refuses pick the Walk-In client from the client list.

## Split service: finish sooner with a second tech (core 1.53.0, no migration, owner switch OFF by default)

- Not the same as **Split Booking** (moves a guest to their own booking/slip). This splits ONE guest's services between techs. Pure planner `utils/splitServices.mjs` (`unitsOf`, `planSplit`, `worthOffering`, `splitServices.test.mjs`): a unit = a main service + its add-ons (kept together); the visit is the guest's units back to back from max(now, booked start); the planner tries moving units to another qualified, free tech (`techFree`, exported from `availability.mjs`; at most 2 units at once, pick-one `exclusive_group` units never overlap) and keeps the plan with the earliest end (fewest moves on a tie). Example: Ana has manicure 5-6 + pedicure 6-7, Maria is free at 5: Maria does the pedicure 5-6 beside it, the client leaves at 6 and 6-7 stays open.
- DB: `db.getSplitPlan(apptId, { guestIndex, allowFixed })` (day built with flex off, the visit left out), `db.applySplit` (moved services first, then the ones that stay move up; restored if a write fails; moved items become fixed), `db.findSplitOffer`, `db.getSplitOfferOn`. Never automatic: `components/calendar/SplitServiceDialog.jsx` shows who does what and when, staff ask the client, then Confirm.
- **Check-in offer** (`app_settings.split_offer`, Online booking rules, default OFF): after Arrived in the Calendar (`offerSplitAtCheckIn`) and in Checkout In progress (`markStage`), only for guests with 2+ services where something is "Any" (flexible), only moves flexible services, only shown when it saves at least `MIN_SAVING` (15) minutes. **Calendar "Split service" button** (appointment details, per guest with 2+ services, pending/booked/arrived, front desk) works with the switch off and also considers services with a chosen tech: moving one asks "This client prefers <tech>. Are you sure you want to split the booking?". Clients and emails are not told. **Add-ons apart (core 1.62.0):** when the by-hand Calendar button finds nothing because a main + its add-ons count as ONE unit, `getSplitPlan` tries again with every service its own unit (`addonsSplit: true`, the dialog adds an amber note that add-ons are usually done on the same nails); an add-on nobody has a `tech_services` row for counts as doable by any tech. The check-in offer is unchanged (add-ons stay with their main). **Superseded for the Calendar button (core 1.66.0):** the Calendar **Split service** button no longer opens the recommendation dialog (the dialog and planner are only used by the check-in offer). It marks that guest as split (`cal_split_guests` in localStorage, this device) so each service is its own block: dragging one moves ONLY that service (a guest whose services are already with different techs behaves the same). Before saving, the move confirm adds warnings: away from the tech the client asked for (`tech_requested`, same "prefers" wording), a tech not ticked for that service, a tech not working at that time; double-bookings still go through `withOverlapConfirm`. Not split = the whole visit still moves together.

## Split Booking (core 1.44.0, migration 065)

- A group booking pays on ONE slip by default. In the Calendar's appointment details each guest heading (never the person who booked) has **Split Booking** (front desk only, while pending / booked / arrived / started) → `components/calendar/SplitGuestDialog.jsx`: pick an existing client, add a new one (matched by phone first, like the appointment form) or **Skip (walk-in)** (keeps the guest's typed name, else "Walk-in") → `db.splitBookingGuest` → RPC `split_appointment_guest` (security definer, `app_is_front_desk()`). The guest's `appointment_items` move unchanged (techs, times, prices, ANY flags) to a new appointment (same status / source / arrival + start marks, own booking ID, staff note "Split from <name>'s group (<code>)"), guests left behind are renumbered, totals adjusted. Split every guest = one slip each. Activity log: a `split` row on both bookings; the automatic "price lowered" row from the total change is deleted in the same transaction so it is never flagged. No email to anyone. Not built: merging bookings back together, splitting from the checkout's In progress screen.

## Tech finished, checkout as finish time & Early finishes report (core 1.33.0, walk-in 0.20.0, migration 059)

- In progress (checkout) shows a green **"<tech> finished"** button per tech with a running service and nothing later in that visit (`runningTechs`, `utils/inProgress.mjs`) -> `db.techFinishedEarly` -> RPC `tech_finished_early` (front desk): ends the running `appointment_items` at the current minute, so online booking / Book a time / walk-in see the time free at once. If nobody presses it, `db.completeAppointment` (checkout/slip save) calls RPC `appointment_checked_out`, so **checkout is the finish time** for anyone still running (best effort, never blocks the sale).
- The booked end is kept in `appointment_items.planned_end_at`; `summarizeDays` counts wait-time turns from `planned_end_at ?? end_at`, so finishing early earns **no extra turn priority** (decided: it would encourage rushing; revisit if the owner changes their mind).
- Every early finish is a row in `early_finishes` (RLS: **owner-only** read (`app_is_owner()`; managers don't see the report or its tab), no direct writes; `source` = 'button' | 'checkout'). The button records any early finish (1+ min); checkout records only when 5+ min before the booked end (the time is freed either way). **Reports -> Early finishes** (`/reports?tab=early`, `pages/reports/EarlyFinishReport.jsx`, pure `utils/earlyFinishReport.mjs`): per team member count, share of completed services, button vs checkout, minutes saved, average, longest, plus every row.
- Only `started` visits get the button (not booked/due ones). Salon time zone is hardcoded America/Toronto in the function (`day`).

## Visit stages: Arrived / Start / Finish / Paid & Reports -> Service times (core 1.35.0, walk-in 0.22.0, migrations 060-061)

- The In progress list also shows who is about to walk in: booked/arrived visits starting within the next 20 minutes (`SOON_MIN`, `isStartingSoon` in `utils/inProgress.mjs`, marked `soon`, label "Starts 2:30pm", no No-show button) so staff see them coming and early arrivals can be marked Arrived; due ones (time passed) stay `dueOnly`.
- Every In progress card has **Arrived** (customer waiting, amber; hidden once work started), **Start** (the tech began work, sky) and per tech **Finish: <name>** (green), then **Paid** = checkout. Arrived/Start open a dialog with **Now** or a typed time -> `db.setServiceArrived` / `db.setServiceStart` -> RPCs `set_service_arrived` / `set_service_start` (not future, not older than a day) -> `appointments.arrived_at` / `service_started_at` (+ `service_start_marked = true`). **Tracking only**: no status change, nothing on the calendar, no effect on turns or availability. A card shows "Waiting" / "Being worked on" / "Client finished, awaiting payment" (`service_end_marked` and nobody still running), and every card has a green **Pay** button (`payStarted` in `Checkout.jsx`: loads that customer's cart and opens the payment, PIN step first when PINs are on).
- **Finish takes the place of No-show** (bottom-left cell of the card) as soon as Arrived (or Start) is pressed, or the visit is started; No-show only shows for a due visit nobody has marked.
- Finish (`db.techFinishedEarly` -> `tech_finished_early`, front desk; migration 062 lets it work on a service already past its booked end, when it only records the finish time) ends that tech's running service now, freeing their time; it also sets `service_ended_at` + `service_end_marked`. It only shows when work has started (`runningTechs`: status started or Start pressed). **Most visits won't press it: checkout does it all** - `appointment_checked_out` (from `db.completeAppointment`) fills `service_started_at` with the scheduled start (marked stays false) and `service_ended_at` = checkout unless Finish already ended everyone running, and finishes anyone still running.
- Early finishes: booked end kept in `appointment_items.planned_end_at`; wait-time turns count from `planned_end_at ?? end_at` (no extra turn priority, deliberately). Each early finish is a row in `early_finishes` (owner-only read, `source` button|checkout; the button records any early finish, checkout 5+ min).
- **Reports -> Service times** (owner only: tab hidden for managers, `early_finishes` RLS uses `app_is_owner()`; `/reports?tab=early`, `pages/reports/EarlyFinishReport.jsx`, pure `utils/visitTimes.mjs` + `utils/earlyFinishReport.mjs`): purpose = let the owner spot problems with **onboarding customers and the customer experience**. Only completed visits whose Start was really pressed (`service_start_marked`) count; unmarked times are never guessed. Shows average/longest wait (Arrived -> Start, needs Arrived pressed), late starts (>5 min after the booked time), visits that ran over the booked length (>5 min), per team member (a visit counts for every tech on it) and by hour of the booked start, then the early finishes (per tech: count, share of completed services, button vs checkout, minutes saved).

## In progress: Today / Previous days (core 1.36.0, walk-in 0.24.0, migration 063)

- `db.getStartedAppointments` now reaches back `PREVIOUS_DAYS` (7) salon days: open visits (booked / arrived / started, `OPEN_STATUSES`) whose first service was on an earlier day are marked `previous` (`isPreviousDay`, `utils/inProgress.mjs`). Checkout's In progress screen has two tabs: **Today** (the old list) and **Previous days**. The tab turns **yellow** (with a count, also a yellow badge on the In progress button) while anything is left there. Previous cards only offer Edit / profile / **Pay** / **No-show** / **Cancel service** (no Arrived / Start / Finish). They never make a tech look busy. Pending (unapproved) bookings are not listed.
- Every visit should be cleared one way or another. Migration 063 redefines `log_appointment_activity()`: a status change to completed / cancelled / no_show on a later salon day than the visit adds a **flag** ("Cleared late: the visit was on <date> but was only closed today") in the activity log. Paying a previous-day visit makes the slip dated TODAY (daily close/payroll of the day it is paid).

## Phone numbers (core 1.40.0)

- Every typed phone box (`/book`, Manage booking, Clients → add, client profile edit, calendar new client, slip form new client, Privacy & terms contact) is `components/PhoneField.jsx`: country-code dropdown (default +1) + the national number, so nobody has to type the leading 1. Pure logic shared with the booking API in `utils/phone.mjs` (`phone.test.mjs`). **Stored format is unchanged for +1** (`1 416-555-0101`, so `phoneDigits` / last-10 matching keeps working); other codes are stored `+44 7911123456`. `formatPhone` shows `+…` numbers as stored. The booking API validates with `normalizePhone` (10 digits for +1, 6–14 for others). The checkout's keypad Phone screen stays 10 digits (+1 only).

## Three kinds of notes (core 1.29.3, labels only, no migration)

- **Staff notes** = `clients.notes`, written by staff on the client profile (shown on Clients / `ClientProfile`).
- **Appointment notes** = `appointments.internal_notes`, written by staff on one booking (appointment form + details; label `cal_staffNotes`).
- **Client notes** = written by the client: `clients.client_notes` (My Appointments → "Notes for staff", shown on the profile) and `appointments.customer_notes` (the note typed on `/book`; staff can also edit it in the appointment form; label `cal_clientNotes`).
Keep these three names in the UI. **Notes button** (core 1.31.1): `AppointmentDetails` has a **Notes** button (pink count badge when any exist) beside View client profile that opens one window with all three (`NoteBlock`: Appointment notes, Client notes = with this booking + on their online profile, Staff notes from the profile; the client row comes from `db.getClientById`). The old inline note blocks in the details are gone; the appointment form still edits the two appointment-level notes.

## Walk-in checkout (optional, off by default; merged from the walk-in repo, core 1.14.0)

- **One switch:** `app_settings.walkin_enabled` ('true' = on; anything else / missing = off), owner toggle in Admin → Settings → Salon & payments (`components/WalkinSwitch.jsx`, `hooks/useWalkin.js` `useWalkinOn()`, which returns `null` while loading — always compare `=== true`). **Off = the app behaves exactly like core**: no Checkout menu items, `/checkout` and `/admin/checkout` redirect home (`components/WalkinGate.jsx`), Calendar / End-of-day "Checkout" opens `/slips/new?appointment=<id>`. **On** adds the Checkout menu (under Today) and the owner's Admin → Checkout page. Walk-in salons turn the switch on **once**; everything else stays as core. Migrations **201–204** (201 PIN/access-code RPCs + `name_vi`, 202 default access code, 203 void code, 204 inserts `walkin_enabled = 'false'`) are safe to run in every salon; the walk-in repo is no longer needed once this is merged.
- **Walk-in version:** `client/src/walkinVersion.js` (`WALKIN_VERSION` + `WALKIN_CHANGELOG`, en + vi), shown by `components/WalkinVersion.jsx` as a small tag under the signed-in email in the header (next to Sign out; desktop/iPad widths), tap it for build time, commit and the changelog, **only while the switch is on**. **With every walk-in change add a changelog entry at the top and bump `WALKIN_VERSION`** (0.x.0 feature, 0.x.y fix). It is separate from `CORE_VERSION`. Strings live in `utils/walkinTranslations.js` (`wk_*`, `ks_*`; every string needs en + vi, a test checks key parity).
- **Code changes need the admin password again (walk-in 0.15.1):** on Admin → Checkout, setting or removing the shared **access code** or the **owner void code** goes through `useRecentPassword()` (`hooks/useRecentPassword.jsx`, modal in `components/PasswordConfirm.jsx`): **removing always asks**; **setting asks unless a correct password was entered in the last 3 minutes** (one window shared by the page, so setting both codes in a row asks once). It re-checks with `signInWithPassword` in the browser (same as `ExportButton` / `AdminGuard`) — a screen-level guard, not a database one; the DB functions still only check the role. Tech PINs are not covered.
- **"New booking" + In progress click-through (walk-in 0.15.0, core 1.19.1):** the menu item formerly "WALK-IN/Checkout" is **New booking** (`wk_checkout`); every click navigates with `state: { fresh: Date.now() }` (`NavLink` `fresh` item in `Layout.jsx`) and `Checkout.jsx` throws away the cart and every open screen (render-time reset keyed on `location.state.fresh`, handled key in `sessionStorage.checkout_fresh_seen` so a reload doesn't clear again). On **In progress**, tapping a customer card only *selects* it (`selectStarted`: loads their appointment into the cart on the right with `stay`, pink ring on the card, no screen change) so reception clicks through customers without Back; each card has **Edit** (`editStarted`, opens the services screen) next to View client profile. Switching is blocked with "Finish or clear the current customer first" only when a half-built walk-in or an *edited* unpaid in-progress cart would be lost (`blocksSwitch`, `baselineRef` = JSON of the lines at load).
- **Edits while paying (walk-in 0.23.1):** on the Pay / PIN steps the cart is `locked` but `allowEdits` keeps Change price / Discount / Add name / Add phone available; opening one sets `resumePay`, and when that edit step returns home an effect (`Checkout.jsx`) reopens the payment with the updated cart (`payCart`), PIN step only if no collector yet. Anything entered on the Pay screen (split amounts) is dropped, since the total changes.
- **Big-block checkout** (`pages/Checkout.jsx`, `components/checkout/*`, optimised for a landscape iPad / touch monitor: tiles ≥ 56 px, no dropdowns): **services first** (group → service tiles, add-ons via the same category rules as `/book`, `utils/addons.mjs`, price if none) → **who is doing it** (step `pickTech`: only techs who can do that service, free ones first, busy ones say "Busy until …" from the In progress list; optional 4-digit PIN) → back to the services for the next one → Pay. The first screen's step id is `home`. The left menu has an **In progress** sub-item under Checkout (`/checkout?inprogress=1`; the page keeps that query in step with the screen). Cart lives in `sessionStorage`. **Pay screen** (`PayScreen.jsx`, math in `utils/checkoutPay.mjs`: `computeSale`, `buildSlip` → `db.addSlip`): cash / credit / debit / gift card / split, big number pad, change due; a tip is **always typed** (no preset percentages) on credit/debit/e-transfer (kept together as non-cash `card_tip`s; e-transfer tips go in `payment_etransfer`, no card fee) and, on the cash screen, a **cash tip** box sits under the keypad next to a fixed "Change to give back" box (nothing jumps while typing; tap a box to type into it). Cash screen math = `cashHandover` in `utils/checkoutPay.mjs`: the bill is covered first, a tip needs cash handed over >= bill + tip, change = what is left after both. A cash tip is saved as `slip_tips.cash_tip` and is part of `payment_cash` (same as the slip form), so payroll's cash tips and the drawer count stay right. Credit surcharge / cash discount reuse `utils/calculations.js`. **Saving creates a normal slip**, so payroll, daily close and reports are unchanged. **Loyalty (core 1.47.0):** `buildSlip({ loyaltySpend })` sets `loyalty_credits_earned` = floor(subtotal before discount / `loyalty_spend_threshold`) for a sale with a client while loyalty is on (same rule as the slip form); PayScreen then calls `db.awardLoyaltyCredits`, and `db.undoCheckoutSale` takes them back (commission stays on the pre-discount price). `db.addSlip` now deletes the slip and throws if its line items or tips fail to insert.
- **The kiosk is ONE shared `receptionist` login**; techs pick their name on screen. PINs, the access code and the void code are an honour-system guard, not a security boundary (RLS only sees the shared account). They are never readable by staff: owner-write table (`kiosk_secrets`) + verifying RPCs (`db.verifyTechPin`, `setTechPin`, `setAccessCode`, `verifyAccessCode`, `verifyVoidCode`, `setVoidCode`; 5 misses lock for 1 minute). **Price change or discount** needs the shared **access code** (starts as `1234` from migration 202 — **change it in Admin → Checkout**). Owner-only **void code** (no default): needed to cancel started services or undo sales older than a minute.
- **PIN to take payment** (walk-in 0.16.0, core 1.29.0, migration 056): only when the owner has "Ask each tech for their PIN" (`kiosk_use_pins`) on AND at least one tech has a PIN (`payPins` in `Checkout.jsx`). Pay → step `collector` = `PinStep` with no tech (walk-in 0.16.1, core 1.29.1, migration 057: `db.identifyPin` → RPC `kiosk_identify_pin` finds whose PIN it is among active techs; one shared miss counter `pin_lookup`, 5 misses lock a minute; `kiosk_set_tech_pin` now refuses a PIN another tech already uses) → Pay. Until then `CartPanel` `hideTotals` replaces the totals with a note. The slip stores `slips.collected_by_tech_id` / `collected_by_name` (`buildSlip` `collectedBy`; `db.addSlip` retries without them if 056 isn't run); shown on Slip detail. Honour-system guard, same as the other PINs. Shown on Slip detail and the Transactions list.
- **Start service** (above Pay; hidden when `use_appointments = 'false'`, when a discount is set, or when the cart came from an appointment) puts the cart on the calendar as ONE walk-in appointment (`source = 'walk_in'`, status `started`, each tech's services back to back from now, `utils/startService.mjs`); a tech with an appointment in the way gets a popup. **In progress** (top of the first screen, count badge, refreshed every minute, `db.getStartedAppointments()`) lists started-but-unpaid customers **plus booked/arrived appointments whose first service time has passed today** (`utils/inProgress.mjs` `isDueNow` / `inProgressList`, tested; pending ones never; the appointment's real status is NOT changed, so Calendar/Today still show it as booked and the activity log doesn't flag no-shows as cancelled-after-start). Due tiles say "Booked 1:00pm" and have a **No-show** button (confirm, no void code, `setAppointmentStatus('no_show')`) next to Cancel service; tap a tile to load it and pay. **Cancel service** → void code → reason → appointment cancelled ("Cancelled at checkout: <reason>"). **Undo last sale** = void (never delete) within a few minutes (`db.undoCheckoutSale`); Daily Close lists the day's voids (`components/VoidedToday.jsx`). **Book a time** (`utils/bookLater.mjs`, `SlotsStep.jsx`) shows free times for the cart's services and books the customer. **Add name / Add phone number** (`NameStep`, `PhoneStep`, `utils/clientMatch.mjs`) match or create a client, otherwise the slip is "Walk-in".
- **Start service also checks the tech is working today** (walk-in 0.15.2): `findUnavailable` in `utils/startService.mjs` (uses `shiftsForDate`; data from `db.getDayLoad().shiftData`) names each tech in the cart who has no shift today and why — `closed` (salon closed), `time_off`, `dayOff` (hours set, not today / empty one-day change) or `noHours` (no regular hours at all) — with the owner's own note when there is one. The popup lists these, then "Would you like to start the service anyway?"; only a warning, so reception can start now and set hours later. It is separate from the appointment-overlap warning (both can show). **Outside hours (walk-in 0.19.1, core 1.32.2):** `findUnavailable` also flags a working tech whose run of services does not fit inside one of their shifts (`outsideShift`: shows their shift and when the service would end) or runs past closing (`afterClose`; closing = the latest shift end of anybody that day, there is no separate salon-hours setting). Same popup, same Start anyway / Switch staff member buttons. **Staff overrun:** `buildDay({ overrun })` / `buildFairDay({ overrun })` lets a service finish up to N minutes past a shift end (a start must still be inside the shift); only the checkout's Book a time passes it (`STAFF_OVERRUN_MIN` = 90, `bookLater.mjs`). The online booking API never passes it (0), so clients can only book services that finish inside a shift. Overlap guard is only turned off when there is an actual conflict.
- **Next booking on the tech list + turn-system switch** (walk-in 0.18.0, core 1.31.0, no migration): "Who is doing the service?" shows each tech's next booking today (`utils/nextBooking.mjs` `nextSlots` from `db.getDayLoad` items/blocks: booked/pending/arrived only, nothing past or running; `slotVerdict`: red `tight` when it starts before now (or when the tech is free again) + service length + cleanup, green `ok`/`free`) on `TechTile` (`slot` prop). **Turn system switch** `app_settings.turn_system` ('true'/'false'; missing = on only if `tech_suggest_mode` is `wait_time`, `turnSystemOn` in `utils/waitTime.mjs`), top of Admin → Turn rotation: off hides the recommendation mode + rotation rules, and `effectiveSuggestMode` forces fair share for the checkout, the check-in card (`CheckInCard`), `db.getDayLoad().mode` and the booking API's `suggestMode`. On: the checkout's "Next" tag recommends the first *free* tech (one whose window fits before their next booking, so red techs are never recommended) by fair share or wait time, per the chosen mode; it is only ever a recommendation.
- **Start service asks for a name** (walk-in 0.17.1, core 1.30.1): with no client, no typed name and no appointment on the cart, `pressStart` shows "Add the customer's name?" — **Add name** opens the Name screen and starts the service when it is saved/picked (`startAfterName`; cancelling just returns), **Skip (walk-in)** starts it as "Walk-in". `startService`/`commitStart` take the cart as an argument so the name just added is used. Name/phone stay editable afterwards (Add name / Add phone buttons).
- **Switch staff member** (walk-in 0.17.0, core 1.30.0): the Start service warning (tech busy / not working) has a third button that removes that tech's service group from the cart (`switchTech` in `Checkout.jsx`; the first conflicting tech's group, else the first group) and reopens the `pickTech` step for it with its add-ons and prices kept. Start service is pressed again afterwards.
- **Today shows a red "No regular hours set for …" banner** (core 1.19.3, `techsWithoutHours` / `techHasHours` in `utils/schedule.mjs`, links to `/staff-hours`): any active tech with no regular pattern that has shifts and hasn't ended, because without it nobody can book them online. Shown to everyone who sees Today; nothing is shown if the patterns can't be loaded. Stricter than the setup checklist's "hours" step (which only needs any pattern row).
- **No scrolling at lg+:** the keypad screens (cash, split amount, tip, gift code, discount, price, access code, PIN, phone) fill the height they are given (`root` class in `PayScreen`, `lg:h-full`; `NumberPad fill` stretches its 4 rows, `lg:min-h-9!`), and the pay-method tiles share the leftover height (each row capped at 12rem, `lg:auto-rows-[minmax(0,12rem)]`, so a single row never stretches full height), so every button is visible at every tile size. Keep that when adding a keypad screen. The Phone screen reopens with the phone + name of a client created on this sale (`cart.client.created` + `phone`) and saves back to that client; the name is typed in a top-pinned card like Add name.
- **Text never leaves its box** (`.checkout-fit` in `index.css`, on the Checkout root): spans/paragraphs get `overflow-wrap: anywhere` (so long names wrap onto more rows instead of spilling) and buttons `overflow: hidden`; **buttons themselves (and their text) never break a word** (walk-in 0.21.1: `overflow-wrap: normal`) — they wrap between words and grow wider instead (In progress cards are a flex-wrap with `min-w-fit`, their two-button rows use `minmax(min-content,1fr)` columns); `breakable()` (Checkout.jsx, Tiles.jsx) adds a break point after a `/`. Keep new checkout screens inside that root and don't use `whitespace-nowrap` on text that can be long.
- **Client profile window** (`components/ClientProfile.jsx`; `ClientDetail` moved out of `pages/Clients.jsx`, helpers in `utils/clientFormat.js`): contact + notes (Edit), Appointments (`db.getClientAppointments`: upcoming first, then recent, with status), favourite techs, marketing consent, online account, past visits. Opened from Clients (click a client), the Calendar's appointment details (**View client profile** button under the phone/email, only when the appointment has a client) and the checkout's In progress cards (same label). `ClientProfile` takes a client id, loads the record and renders in a portal on top (z-60). The checkout's own Name/Phone buttons still open the small read-only `ClientInfo` card.
- **Phone / email lock** (migration 045, trigger `clients_contact_lock`): blank = anyone may add; phone already filled = owner only; **email already filled = front desk (receptionist/manager/owner) may fix it when the client has no online account** (migration 050, profile "Change email"; also copied onto the client's pending/booked appointments by `db.updateClient`); an email of a client with an online account (`client_accounts`) = nobody (staff "Reset login" first). Changing an email switches `marketing_opt_in` off (consent was for the old address). Service-role calls (booking API) are not blocked. `db.mergeClients` keeps the kept client's phone/email and only fills blanks. Not yet in the activity log. **Verified email** (migration 046, `client_accounts.email_verified_at`): set when an account is created from an emailed invite link (`account-join`; backfilled for existing invite accounts); self-made `/book/account` accounts stay unverified until email verification exists. Staff see a green "Verified email" tag (`VerifiedEmail` in `ClientProfile.jsx`) in the Clients list and the profile, from `db.getVerifiedClientIds()` (RPC `client_verified_ids`, front desk). Reset login drops it with the account.
- **Tile sizes** List / Small / Medium / Large (`components/checkout/ViewSwitch.jsx`, `utils/viewSize.mjs`) apply to every checkout screen; the `short:` Tailwind variant (`@custom-variant short`, max-height 820 px) tightens short screens. `components/LanguageToggle.jsx` replaced the old VI/EN button in the header (app-wide, remembered per device); `LanguageContext` also gives `setLang` and `svcName(service)` (Vietnamese name when the device is in Vietnamese and `service_catalog.name_vi` exists; `utils/serviceName.mjs`). `db.hasNameVi()` is true only once 201 has run, so the service import's "Vietnamese name" column starts working then.
- **Copying a salon's menu to a new project:** `supabase/copy_config.sql` (PART A1 = services only, A2 = everything but clients/slips/logins/codes, PART B imports). Re-run safe.
- Pure logic is tested: `cd client && npm test` runs the walk-in tests (`addons`, `walkin`, `checkout`, `checkoutPay`, `startService`, `viewSize`, `clientMatch`, `bookLater`) and the service import tests. When adding a test file, add it to the `test` script in `client/package.json`.

- **Visit stages + rename in the Calendar's appointment details (core 1.67.0, walk-in 0.29.0, no migration):** `AppointmentDetails.jsx` shows a **Visit progress** box for today's booked/arrived/started visits (front desk): **Arrived**, **Start** (each with Now or a typed time, `db.setServiceArrived` / `setServiceStart`; also moves the calendar status to arrived / started like the status box), **Finish: <tech>** per running tech (`db.techFinishedEarly`, same `runningTechs` as Checkout → In progress) and **No-show** (confirm; only before anyone arrived). A **pencil by the name** renames a walk-in / "no name" / client-less booking (`db.renameAppointmentCustomer`: this appointment only, never the shared Walk-In client record); real clients are renamed on their profile. Needs migrations 060/061/059 like the In progress list.

- **/book keeps the service picks (core 1.67.1, no migration):** `BookingPage.jsx` saves the cart (guests, their names, services + add-ons, chosen professionals, "Myself" on/off, the solo professional) to `localStorage.book_picks_v1` as it changes, for 3 hours, and restores it on the next open of `/book` ("We kept your choices from earlier · Start over"; services/techs that no longer exist are dropped). Never saved: contact details, notes, the chosen time (times go stale). Cleared on booking, Start over, or an empty cart. A rebook link or the Google `?resume=1` draft wins over it. Separate from the 30-minute `sessionStorage` Google draft.

- **Calendar Display button: text size + row height (core 1.68.0, no migration):** Calendar toolbar → **Display** opens two 4-way switches, saved per device (`localStorage` `cal_text_size` / `cal_row_size`): **Text size** Small (the old look, default) / Medium / Large / Extra large, and **Row height** Compact (52 px/hour) / Normal (72) / Tall (108) / Extra tall (144). Pure sizes in `utils/calendarView.mjs` (`calendarView.test.mjs`); `CalendarGrid` takes `textSize` / `rowSize` and scales booking text, badges, icons, tech headers, the time column and the minimum column width (wider columns scroll sideways). Use "Scheduled staff only" with it to give the remaining columns more room. Not built yet: List view, Now & Next view, one-tech-at-a-time view.

- **Till float, tax rate, daily close flag, currency live under Admin → Checkout (core 1.68.5):** `components/PaymentsCard.jsx` (each box saves by itself when you leave it, toast; shown first on `CheckoutSettings.jsx`). **Salon & payments** shows the same card only while the walk-in checkout switch is OFF (`useWalkinOn() === false`), because Admin → Checkout is hidden then and a core salon would otherwise lose its tax-rate box. They no longer use the Save bar.

- **Money settings live under Admin → Checkout and Payments (core 1.69.0, walk-in 0.30.0; supersedes the 1.68.5 note):** `components/MoneyCards.jsx` stacks Payments (`PaymentsCard`: till float, tax rate, daily close flag, currency), Credit card surcharge, Cash discount and Discount presets; every box saves by itself (toast), no Save bar. **Salon information** (`/admin/settings`, was "Salon & payments") keeps name, address, maps link, phone, the setup checklist and the walk-in switch, and shows the same `MoneyCards` stack only while the walk-in checkout switch is OFF (Admin → Checkout is hidden then, so a core salon would lose its tax box). Sidebar Settings order: Salon information, Checkout and Payments (walk-in on), Nail techs, Services, Turn rotation, Online booking, …

- **Security options moved into Logins & Security (core 1.69.1):** the separate Security tab is gone. The same switches (sign out after inactivity, hide client phone/email, record staff sign-ins, staff money review, the always-on list, the default-access-code reminder) now sit at the bottom of Admin → Logins & Security (`/admin/logins`) as `SecurityOptions` (still `pages/admin/SecuritySettings.jsx`, imported by `StaffSettings.jsx`, still instant-save, still OFF by default). `/admin/security` redirects to `/admin/logins`, so older links and bookmarks still work. Wherever this file says "Admin → Security", read "Logins & Security".

- **Loyalty settings inside Checkout/Payments/Loyalty (core 1.70.0, walk-in 0.30.1):** the Admin → Checkout page (sidebar label "Checkout/Payments/Loyalty", `ks_nav`) ends with the loyalty form (`<AdminSettings section="loyalty" embedded />`: switch, spend rules, reward goal, reset credits, its own Save bar). The separate Loyalty sidebar item shows only while the walk-in checkout switch is OFF; `/admin/loyalty` still works as a page either way (Referrals links to it).

- **Privacy/Terms inside the Emails page (core 1.71.0):** the sidebar item "Emails" is now **Email and Privacy/Terms** (`/admin/emails`); the Privacy & terms editor (`LegalSettings`, `embedded`) sits at the bottom of it with its own small Save button (the page's floating Save bar belongs to the email settings, and two bars would overlap). The separate sidebar entry is gone; `/admin/legal` still opens the same editor as its own page.

- **Settings regrouped (core 1.72.0, walk-in 0.31.0; supersedes the 1.68.5 / 1.69.0 / 1.70.0 / 1.71.0 notes above about Checkout/Payments/Loyalty and Email and Privacy/Terms):** the sidebar's Settings area has four small groups: **Salon** (Salon information, Branding, Nail techs, Services, Turn rotation), **Selling** (Checkout & payments, Loyalty), **Online** (Online booking, Email, Privacy & terms), **Admin** (Logins & Security, Activity log). **Checkout & payments** (`/admin/checkout`, `CheckoutSettings.jsx`) no longer needs the walk-in switch and has tabs via `?tab=`: **Payments** (till float, tax rate, daily close flag, currency, credit card surcharge, cash discount: typed fields edited as a draft and saved together with the floating Save bar; pure helpers `utils/paymentSettings.mjs`, `paymentSettings.test.mjs`; cards in `components/MoneyCards.jsx` `PaymentsTab`), **Discounts** (discount presets, add / delete / drag save at once) and **Checkout screen** (access code, void code, PINs, skip button, undo window; only while the walk-in checkout is on). **Loyalty** (`/admin/loyalty`) and **Privacy & terms** (`/admin/legal`) are their own pages again. **Email** (`/admin/emails`) has tabs `?tab=`: Your notifications (staff notify addresses), Client emails (confirmation emails, which emails, email details) and Online accounts (account security emails, Continue with Google); one floating Save bar for its typed fields. Security options still sit at the bottom of Logins & Security. Not done: a Settings search box, moving Turn rotation into Nail techs.
