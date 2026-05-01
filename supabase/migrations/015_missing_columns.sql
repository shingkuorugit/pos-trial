-- Columns that exist in schema.sql but were never added via migration.
-- Safe to run multiple times (all use IF NOT EXISTS).

-- slips: client_name and surcharge_amount were in schema.sql but missing from 001_initial
alter table slips add column if not exists client_name      text;
alter table slips add column if not exists surcharge_amount numeric(10,2) not null default 0;

-- slip_line_items: old migration had price_override; schema.sql uses price + snapshot columns
alter table slip_line_items add column if not exists tech_name           text;
alter table slip_line_items add column if not exists tech_commission_pct numeric(5,4);
alter table slip_line_items add column if not exists service_name        text;
alter table slip_line_items add column if not exists service_category    text;
alter table slip_line_items add column if not exists price               numeric(10,2);
alter table slip_line_items add column if not exists sort_order          integer not null default 0;

-- slip_tips: tech_name snapshot was added in schema.sql but not in original migration
alter table slip_tips add column if not exists tech_name text;

-- app_settings: old migration created "settings"; schema.sql uses "app_settings"
create table if not exists app_settings (
  key   text primary key,
  value text not null
);
alter table app_settings enable row level security;
drop policy if exists "auth_all" on app_settings;
create policy "auth_all" on app_settings for all to authenticated using (true) with check (true);

-- Seed defaults (skip if already present)
insert into app_settings (key, value) values
  ('tax_rate',               '0.13'),
  ('salon_name',             'Nail Studio'),
  ('currency',               'CAD'),
  ('credit_surcharge_mode',  'percent'),
  ('credit_surcharge_value', '0'),
  ('cash_discount_pct',      '0'),
  ('till_float',             '150')
on conflict (key) do nothing;

-- daily_closes: old migration created "daily_close" (singular); app uses "daily_closes" (plural)
-- Create the plural table if it doesn't already exist
create table if not exists daily_closes (
  id                 uuid primary key default gen_random_uuid(),
  date               date not null unique,
  expected_cash      numeric(10,2) not null default 0,
  expected_credit    numeric(10,2) not null default 0,
  expected_debit     numeric(10,2) not null default 0,
  expected_gift_card numeric(10,2) not null default 0,
  expected_etransfer numeric(10,2) not null default 0,
  actual_cash        numeric(10,2) not null default 0,
  actual_credit      numeric(10,2) not null default 0,
  actual_debit       numeric(10,2) not null default 0,
  actual_gift_card   numeric(10,2) not null default 0,
  actual_etransfer   numeric(10,2) not null default 0,
  variance_cash      numeric(10,2) not null default 0,
  variance_credit    numeric(10,2) not null default 0,
  variance_debit     numeric(10,2) not null default 0,
  variance_gift_card numeric(10,2) not null default 0,
  variance_etransfer numeric(10,2) not null default 0,
  closed_by          uuid references auth.users(id),
  closed_at          timestamptz,
  notes              text
);
alter table daily_closes enable row level security;
drop policy if exists "auth_all" on daily_closes;
create policy "auth_all" on daily_closes for all to authenticated using (true) with check (true);

-- user_profiles: may not exist if only old migrations were run
create table if not exists user_profiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  role    text not null default 'tech' check (role in ('owner', 'manager', 'tech')),
  tech_id uuid,
  name    text
);
alter table user_profiles enable row level security;
drop policy if exists "auth_all" on user_profiles;
create policy "auth_all" on user_profiles for all to authenticated using (true) with check (true);
