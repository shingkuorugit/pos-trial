-- ═══════════════════════════════════════════════════════════════════════════
-- 041 — Emailing clients (Clients → Email clients, owner only)
--   • promotions to clients who agreed to marketing email (CASL express consent)
--   • a one-off invite for imported clients to create an online account
--   • an unsubscribe link in every one of those emails
-- Sending happens only in the server function api/_lib/clientMail.mjs (service
-- role); the public booking API handles unsubscribe + invite sign-up.
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- Consent history can now also say the client unsubscribed from an email link.
alter table clients drop constraint if exists clients_marketing_consent_source_check;
alter table clients add constraint clients_marketing_consent_source_check
  check (marketing_consent_source is null or marketing_consent_source in ('online', 'staff', 'unsubscribe'));

-- When this client was last sent an "create your online account" invite.
alter table clients add column if not exists account_invited_at timestamptz;

-- One secret unsubscribe token per client, used in email links. Not readable by
-- any staff role (RLS on, no policies): only the server functions use it.
create table if not exists client_marketing_tokens (
  client_id  uuid primary key references clients(id) on delete cascade,
  token      uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table client_marketing_tokens enable row level security;

-- Account invites: only a SHA-256 of the emailed token is stored.
create table if not exists client_invites (
  token_hash text primary key,
  client_id  uuid not null references clients(id) on delete cascade,
  email      text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index if not exists client_invites_client_idx on client_invites (client_id);
alter table client_invites enable row level security;

-- One row per send (promotion or invites), for the owner's history.
create table if not exists email_campaigns (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('promo', 'invite')),
  subject       text not null,
  body          text not null default '',
  button_label  text,
  button_url    text,
  created_by    uuid,
  created_by_name text,
  created_at    timestamptz not null default now(),
  planned_count integer not null default 0,
  sent_count    integer not null default 0,
  skipped_count integer not null default 0,
  last_sent_at  timestamptz
);
alter table email_campaigns enable row level security;
drop policy if exists "owner read" on email_campaigns;
create policy "owner read" on email_campaigns for select to authenticated using (app_is_owner());

-- Which clients have an online account (client_accounts itself stays hidden).
create or replace function clients_with_accounts() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.client_id from client_accounts a where app_is_owner()
$$;
revoke all on function clients_with_accounts() from public, anon;
grant execute on function clients_with_accounts() to authenticated;
