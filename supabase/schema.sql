-- ============================================================
-- Nail POS — Supabase Schema
-- Run this entire file once in the Supabase SQL Editor.
-- ============================================================

-- ── Extensions ───────────────────────────────────────────────
create extension if not exists "pgcrypto";

-- ── User Profiles ─────────────────────────────────────────────
-- Links Supabase Auth users to app roles.
-- After creating a user in Auth, insert a row here manually.
create table if not exists user_profiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  role    text not null default 'tech' check (role in ('owner', 'manager', 'tech')),
  tech_id uuid,          -- populated after nail_techs row exists
  name    text
);

-- ── Nail Techs ────────────────────────────────────────────────
create table if not exists nail_techs (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  commission_pct numeric(5,4) not null default 0.45,
  is_active      boolean not null default true,
  user_id        uuid references auth.users(id),
  created_at     timestamptz default now()
);

alter table user_profiles
  drop constraint if exists fk_tech_id;
alter table user_profiles
  add constraint fk_tech_id foreign key (tech_id) references nail_techs(id);

-- ── Service Catalog ───────────────────────────────────────────
create table if not exists service_catalog (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  category   text not null,
  price      numeric(10,2) not null,
  is_active  boolean not null default true,
  created_at timestamptz default now()
);

-- ── Clients ───────────────────────────────────────────────────
create table if not exists clients (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  phone           text,
  email           text,
  visit_count     integer not null default 0,
  last_visit_date date,
  visit_dates     jsonb not null default '[]'::jsonb,
  notes           text,
  created_at      timestamptz default now()
);

-- ── Slips ─────────────────────────────────────────────────────
create table if not exists slips (
  id                 uuid primary key default gen_random_uuid(),
  date               date not null,
  client_id          uuid references clients(id),
  client_name        text,
  created_by         uuid references auth.users(id),
  status             text not null default 'open',
  is_voided          boolean not null default false,
  discount_amount    numeric(10,2) not null default 0,
  discount_reason    text,
  payment_cash       numeric(10,2) not null default 0,
  payment_credit     numeric(10,2) not null default 0,
  payment_debit      numeric(10,2) not null default 0,
  payment_gift_card  numeric(10,2) not null default 0,
  tax_rate           numeric(7,6) not null default 0.13,
  subtotal           numeric(10,2) not null default 0,
  tax_amount         numeric(10,2) not null default 0,
  surcharge_amount   numeric(10,2) not null default 0,
  total              numeric(10,2) not null default 0,
  notes              text,
  created_at         timestamptz default now()
);

-- ── Slip Line Items ───────────────────────────────────────────
create table if not exists slip_line_items (
  id                  uuid primary key default gen_random_uuid(),
  slip_id             uuid not null references slips(id) on delete cascade,
  tech_id             uuid references nail_techs(id),
  tech_name           text,
  tech_commission_pct numeric(5,4),
  service_id          uuid references service_catalog(id),
  service_name        text,
  service_category    text,
  price               numeric(10,2) not null,
  commission_base     numeric(10,2) not null,
  commission_amount   numeric(10,2) not null,
  sort_order          integer not null default 0
);

-- ── Slip Tips ─────────────────────────────────────────────────
create table if not exists slip_tips (
  id        uuid primary key default gen_random_uuid(),
  slip_id   uuid not null references slips(id) on delete cascade,
  tech_id   uuid references nail_techs(id),
  tech_name text,
  cash_tip  numeric(10,2) not null default 0,
  card_tip  numeric(10,2) not null default 0
);

-- ── Daily Closes ──────────────────────────────────────────────
create table if not exists daily_closes (
  id                 uuid primary key default gen_random_uuid(),
  date               date not null unique,
  expected_cash      numeric(10,2) not null default 0,
  expected_credit    numeric(10,2) not null default 0,
  expected_debit     numeric(10,2) not null default 0,
  expected_gift_card numeric(10,2) not null default 0,
  actual_cash        numeric(10,2) not null default 0,
  actual_credit      numeric(10,2) not null default 0,
  actual_debit       numeric(10,2) not null default 0,
  actual_gift_card   numeric(10,2) not null default 0,
  variance_cash      numeric(10,2) not null default 0,
  variance_credit    numeric(10,2) not null default 0,
  variance_debit     numeric(10,2) not null default 0,
  variance_gift_card numeric(10,2) not null default 0,
  closed_by          uuid references auth.users(id),
  closed_at          timestamptz,
  notes              text
);

-- ── Payroll Runs ──────────────────────────────────────────────
create table if not exists payroll_runs (
  id           uuid primary key default gen_random_uuid(),
  week_start   date not null unique,
  week_end     date not null,
  generated_by uuid references auth.users(id),
  generated_at timestamptz default now()
);

-- ── Payroll Line Items ────────────────────────────────────────
create table if not exists payroll_line_items (
  id             uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references payroll_runs(id) on delete cascade,
  tech_id        uuid references nail_techs(id),
  tech_name      text,
  total_revenue  numeric(10,2) not null default 0,
  total_commission  numeric(10,2) not null default 0,
  total_tips_cash   numeric(10,2) not null default 0,
  total_tips_card   numeric(10,2) not null default 0,
  total_payout      numeric(10,2) not null default 0,
  slip_count        integer not null default 0
);

-- ── App Settings ──────────────────────────────────────────────
create table if not exists app_settings (
  key   text primary key,
  value text not null
);

insert into app_settings (key, value) values
  ('tax_rate',               '0.13'),
  ('salon_name',             'Nail Studio'),
  ('currency',               'CAD'),
  ('credit_surcharge_mode',  'percent'),
  ('credit_surcharge_value', '0'),
  ('cash_discount_pct',      '0')
on conflict (key) do nothing;

-- ============================================================
-- Row Level Security
-- Simple policy: any authenticated user can read/write.
-- Blocks all anonymous access.
-- ============================================================

alter table user_profiles      enable row level security;
alter table nail_techs         enable row level security;
alter table service_catalog    enable row level security;
alter table clients            enable row level security;
alter table slips              enable row level security;
alter table slip_line_items    enable row level security;
alter table slip_tips          enable row level security;
alter table daily_closes       enable row level security;
alter table payroll_runs       enable row level security;
alter table payroll_line_items enable row level security;
alter table app_settings       enable row level security;

drop policy if exists "auth_all" on user_profiles;
drop policy if exists "auth_all" on nail_techs;
drop policy if exists "auth_all" on service_catalog;
drop policy if exists "auth_all" on clients;
drop policy if exists "auth_all" on slips;
drop policy if exists "auth_all" on slip_line_items;
drop policy if exists "auth_all" on slip_tips;
drop policy if exists "auth_all" on daily_closes;
drop policy if exists "auth_all" on payroll_runs;
drop policy if exists "auth_all" on payroll_line_items;
drop policy if exists "auth_all" on app_settings;

create policy "auth_all" on user_profiles      for all to authenticated using (true) with check (true);
create policy "auth_all" on nail_techs         for all to authenticated using (true) with check (true);
create policy "auth_all" on service_catalog    for all to authenticated using (true) with check (true);
create policy "auth_all" on clients            for all to authenticated using (true) with check (true);
create policy "auth_all" on slips              for all to authenticated using (true) with check (true);
create policy "auth_all" on slip_line_items    for all to authenticated using (true) with check (true);
create policy "auth_all" on slip_tips          for all to authenticated using (true) with check (true);
create policy "auth_all" on daily_closes       for all to authenticated using (true) with check (true);
create policy "auth_all" on payroll_runs       for all to authenticated using (true) with check (true);
create policy "auth_all" on payroll_line_items for all to authenticated using (true) with check (true);
create policy "auth_all" on app_settings       for all to authenticated using (true) with check (true);

-- ============================================================
-- SETUP INSTRUCTIONS
-- ============================================================
-- 1. Run this file in Supabase SQL Editor.
-- 2. Go to Authentication → Users and create your staff accounts.
-- 3. For each user, insert a row in user_profiles:
--
--    insert into user_profiles (id, role, name) values
--      ('<auth-user-uuid>', 'owner',   'Your Name');
--
--    insert into user_profiles (id, role, name) values
--      ('<auth-user-uuid>', 'manager', 'Manager Name');
--
--    -- For nail techs: first insert into nail_techs, then link:
--    insert into nail_techs (name, commission_pct) values ('Amy', 0.45);
--    -- then get the new tech id from the result and use it:
--    insert into user_profiles (id, role, tech_id, name) values
--      ('<auth-user-uuid>', 'tech', '<nail-tech-uuid>', 'Amy');
--
-- 4. Add your .env file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
-- ============================================================
