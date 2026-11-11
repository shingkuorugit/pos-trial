-- ═══════════════════════════════════════════════════════════════════════════
-- 021 — Public booking page support. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- Attempt counter for the public booking API (booking spam, lookup guessing).
-- Only the server (service role) touches this table: RLS on, no policies.
create table if not exists booking_rate_hits (
  id         bigserial primary key,
  key        text not null,
  created_at timestamptz not null default now()
);
create index if not exists booking_rate_hits_key_idx on booking_rate_hits (key, created_at);
alter table booking_rate_hits enable row level security;

-- Faster "manage my booking" lookups by phone.
create index if not exists appointments_phone_idx on appointments (customer_phone);
