-- 071: waitlist. A client (online, or staff on their behalf) asks to be told when a time opens for their services.
-- When a booking is cancelled or moved, matching people get an emailed "Take this time" link (waitlist_offers).
-- The first to press it wins (the server re-checks the time is still free). If they already have a later booking
-- (replace_appointment_id) it is MOVED to the earlier time, which frees the later time for the next person.
-- Only the server (service role) writes; front desk can read the list. Owner switch app_settings.waitlist_enabled
-- ('true' = on, default off), waitlist_offer_minutes (default 15), waitlist_max_offers (offers per time, default 2). Safe to re-run.
create table if not exists waitlist_entries (
  id                     uuid primary key default gen_random_uuid(),
  created_at             timestamptz not null default now(),
  client_id              uuid references clients(id) on delete set null,
  customer_name          text not null,
  customer_phone         text,
  customer_email         text not null,
  lines                  jsonb not null,                      -- [{ serviceId, techId, asAddon }] for one guest
  date_from              date not null,
  date_to                date not null,
  days_of_week           int[],                               -- 0 = Sunday ... 6; null = any day
  start_min              int not null default 0,              -- earliest start the client accepts (minutes after midnight)
  end_min                int not null default 1440,           -- latest start
  status                 text not null default 'waiting' check (status in ('waiting', 'booked', 'cancelled', 'expired')),
  replace_appointment_id uuid references appointments(id) on delete set null,
  source                 text not null default 'online' check (source in ('online', 'staff')),
  manage_hash            text not null unique,                -- SHA-256 of the token in the "leave the waitlist" link
  created_by_name        text,
  booked_appointment_id  uuid references appointments(id) on delete set null,
  booked_at              timestamptz
);
create index if not exists waitlist_entries_status_idx on waitlist_entries (status, date_from, date_to);

create table if not exists waitlist_offers (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid not null references waitlist_entries(id) on delete cascade,
  date        date not null,
  start_min   int not null,
  token_hash  text not null unique,                           -- SHA-256 of the token in the emailed link
  status      text not null default 'sent' check (status in ('sent', 'claimed', 'taken', 'expired')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists waitlist_offers_entry_idx on waitlist_offers (entry_id, status);
create index if not exists waitlist_offers_slot_idx on waitlist_offers (date, start_min, status);

alter table waitlist_entries enable row level security;
alter table waitlist_offers enable row level security;
drop policy if exists "front desk read" on waitlist_entries;
create policy "front desk read" on waitlist_entries for select to authenticated using (app_is_front_desk());
-- waitlist_offers: no policies (only the booking API's service role touches it)
