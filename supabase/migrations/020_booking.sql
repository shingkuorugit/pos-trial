-- ═══════════════════════════════════════════════════════════════════════════
-- 020 — Booking system (appointments, tech shifts, online booking settings)
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- Needed so the double-booking guard can combine "same tech" (uuid =) with
-- "overlapping time range" (&&) in one exclusion constraint.
create extension if not exists btree_gist;

-- ── Services: length + online visibility ───────────────────────────────────
alter table service_catalog add column if not exists duration_min    integer not null default 30;
alter table service_catalog add column if not exists bookable_online boolean not null default true;
alter table service_catalog drop constraint if exists service_catalog_duration_chk;
alter table service_catalog add constraint service_catalog_duration_chk
  check (duration_min between 5 and 600);

-- ── Techs: booking profile ─────────────────────────────────────────────────
alter table nail_techs add column if not exists bookable_online boolean not null default true;
alter table nail_techs add column if not exists calendar_color  text;
alter table nail_techs add column if not exists bio             text;
alter table nail_techs add column if not exists sort_order      integer not null default 0;

-- Which services each tech is qualified to perform.
create table if not exists tech_services (
  tech_id    uuid not null references nail_techs(id)      on delete cascade,
  service_id uuid not null references service_catalog(id) on delete cascade,
  primary key (tech_id, service_id)
);

-- ── Shifts (repeating patterns) ──────────────────────────────────────────────────
-- A regular shift pattern repeats every `repeat_weeks` weeks starting from
-- `start_date` (week 1 = the Mon–Sun week containing start_date).
-- `shifts` = [{ "week": 1, "day": 1, "start": "10:00", "end": "19:00" }, …]
--   day: 1 = Monday … 7 = Sunday. Several entries per day are allowed (breaks).
-- For any date the pattern with the latest start_date <= date (and end_date
-- null or >= date) applies.
create table if not exists tech_shift_patterns (
  id           uuid primary key default gen_random_uuid(),
  tech_id      uuid not null references nail_techs(id) on delete cascade,
  start_date   date not null,
  end_date     date,
  repeat_weeks smallint not null default 1 check (repeat_weeks between 1 and 4),
  shifts       jsonb not null default '[]',
  created_at   timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists tech_shift_patterns_tech_idx on tech_shift_patterns (tech_id, start_date);

-- One-off change to a single day. shifts = [] means "not working that day".
-- `shifts` = [{ "start": "10:00", "end": "15:00" }, …]
create table if not exists tech_shift_overrides (
  id      uuid primary key default gen_random_uuid(),
  tech_id uuid not null references nail_techs(id) on delete cascade,
  date    date not null,
  shifts  jsonb not null default '[]',
  unique (tech_id, date)
);

-- Full-day time off. tech_id null = business closed for everyone (holiday).
create table if not exists time_off (
  id         uuid primary key default gen_random_uuid(),
  tech_id    uuid references nail_techs(id) on delete cascade,
  start_date date not null,
  end_date   date not null,
  reason     text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists time_off_dates_idx on time_off (start_date, end_date);

-- Partial-day blocked time on the calendar (lunch, meeting, training…).
create table if not exists blocked_times (
  id         uuid primary key default gen_random_uuid(),
  tech_id    uuid not null references nail_techs(id) on delete cascade,
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  reason     text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (end_at > start_at)
);
create index if not exists blocked_times_range_idx on blocked_times (start_at);

-- ── Appointments ───────────────────────────────────────────────────────────
create table if not exists appointments (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid references clients(id) on delete set null,
  customer_name   text not null,
  customer_phone  text not null,
  customer_email  text,
  status          text not null default 'booked'
                  check (status in ('pending','booked','arrived','started','completed','no_show','cancelled')),
  source          text not null default 'staff' check (source in ('online','staff','walk_in')),
  total_price     numeric(10,2) not null default 0,
  customer_notes  text,
  internal_notes  text,
  -- Secret code in the customer's cancel / reschedule link.
  manage_token    text not null unique
                  default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  slip_id         uuid references slips(id) on delete set null,
  approved_by     uuid references auth.users(id),
  approved_at     timestamptz,
  cancelled_at    timestamptz,
  cancel_reason   text,
  cancelled_by_customer boolean not null default false,
  seen_by_staff   boolean not null default false,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists appointments_status_idx on appointments (status);
create index if not exists appointments_client_idx on appointments (client_id);

-- One row per service per guest. Guests in a group share one appointment.
create table if not exists appointment_items (
  id              uuid primary key default gen_random_uuid(),
  appointment_id  uuid not null references appointments(id) on delete cascade,
  guest_index     smallint not null default 0,   -- 0 = the person who booked
  guest_name      text,
  service_id      uuid references service_catalog(id) on delete set null,
  service_name    text not null,                 -- snapshot
  tech_id         uuid not null references nail_techs(id),
  tech_requested  boolean not null default false,-- customer picked this tech specifically
  start_at        timestamptz not null,
  end_at          timestamptz not null,
  price           numeric(10,2) not null default 0,
  -- false when the appointment is cancelled → frees the time slot
  active          boolean not null default true,
  -- staff can deliberately double-book ("book anyway"); online bookings never can
  enforce_no_overlap boolean not null default true,
  sort_order      integer not null default 0,
  check (end_at > start_at)
);
create index if not exists appointment_items_range_idx on appointment_items (start_at);
create index if not exists appointment_items_appt_idx  on appointment_items (appointment_id);

-- Hard guarantee: a tech can never have two overlapping active bookings,
-- even if two customers press "Book" at the same instant.
alter table appointment_items drop constraint if exists appointment_items_no_overlap;
alter table appointment_items add constraint appointment_items_no_overlap
  exclude using gist (tech_id with =, tstzrange(start_at, end_at, '[)') with &&)
  where (active and enforce_no_overlap);

-- Keep items' `active` flag in step with the appointment status.
create or replace function sync_appointment_items_active() returns trigger as $$
begin
  if new.status is distinct from old.status then
    update appointment_items
       set active = (new.status <> 'cancelled')
     where appointment_id = new.id;
  end if;
  new.updated_at := now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists appointments_status_sync on appointments;
create trigger appointments_status_sync
  before update on appointments
  for each row execute function sync_appointment_items_active();

-- ── Row level security (staff only; the public booking page goes through ──
-- ── server functions using the service role, never the anon key)        ──
alter table tech_services        enable row level security;
alter table tech_shift_patterns  enable row level security;
alter table tech_shift_overrides enable row level security;
alter table time_off             enable row level security;
alter table blocked_times        enable row level security;
alter table appointments         enable row level security;
alter table appointment_items    enable row level security;

drop policy if exists "auth_all" on tech_services;
drop policy if exists "auth_all" on tech_shift_patterns;
drop policy if exists "auth_all" on tech_shift_overrides;
drop policy if exists "auth_all" on time_off;
drop policy if exists "auth_all" on blocked_times;
drop policy if exists "auth_all" on appointments;
drop policy if exists "auth_all" on appointment_items;
create policy "auth_all" on tech_services        for all to authenticated using (true) with check (true);
create policy "auth_all" on tech_shift_patterns  for all to authenticated using (true) with check (true);
create policy "auth_all" on tech_shift_overrides for all to authenticated using (true) with check (true);
create policy "auth_all" on time_off             for all to authenticated using (true) with check (true);
create policy "auth_all" on blocked_times        for all to authenticated using (true) with check (true);
create policy "auth_all" on appointments         for all to authenticated using (true) with check (true);
create policy "auth_all" on appointment_items    for all to authenticated using (true) with check (true);

-- ── Booking settings (edited on the Appointment Settings page) ─────────────
insert into app_settings (key, value) values
  ('booking_enabled',              'false'),  -- public page off until you're ready
  ('booking_slot_interval_min',    '15'),
  ('booking_min_notice_min',       '120'),
  ('booking_max_advance_days',     '60'),
  ('booking_cancel_cutoff_hours',  '24'),
  ('booking_approval_threshold',   '0'),      -- $ pre-tax; 0 = never needs approval
  ('booking_max_group_size',       '4'),
  ('booking_email_confirmations',  'false')
on conflict (key) do nothing;

-- ── Starting data: every active tech can do every active service ──────────
-- (Owner then unticks the advanced services per tech on their profile.)
-- Only runs while tech_services is empty, so re-running never undoes edits.
insert into tech_services (tech_id, service_id)
select t.id, s.id
  from nail_techs t cross join service_catalog s
 where t.is_active and s.is_active
   and not exists (select 1 from tech_services)
on conflict do nothing;
