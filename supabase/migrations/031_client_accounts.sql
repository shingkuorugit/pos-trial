-- ═══════════════════════════════════════════════════════════════════════════
-- 031 — Client accounts for the public booking pages ("My appointments").
-- Completely separate from staff logins (auth.users): a client password can
-- never open the staff app. Only the public booking API (service role) reads
-- or writes these tables — RLS on, no policies.
-- Staff see "has an online account" and can reset it through the two
-- security-definer functions below (front desk only).
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists client_accounts (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null unique references clients(id) on delete cascade,
  email         text not null,                 -- login name, stored lower-case
  password_hash text not null,                 -- scrypt, see api/_lib/clientAuth.mjs
  created_at    timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists client_accounts_email_key on client_accounts (lower(email));
alter table client_accounts enable row level security;

create table if not exists client_sessions (
  token_hash  text primary key,                -- sha-256 of the token kept on the device
  account_id  uuid not null references client_accounts(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists client_sessions_account_idx on client_sessions (account_id);
create index if not exists client_sessions_expires_idx on client_sessions (expires_at);
alter table client_sessions enable row level security;

-- When did this client create an online account? (null = none). Front desk only.
create or replace function client_account_created(p_client_id uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select a.created_at from client_accounts a
   where a.client_id = p_client_id and app_is_front_desk()
$$;

-- "Reset login": deletes the account (and its sessions). The client creates a
-- new password from their next booking / Manage booking. Front desk only.
create or replace function reset_client_account(p_client_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  delete from client_accounts where client_id = p_client_id;
  return found;
end $$;

-- Client merge: keep the duplicate's account if the keeper has none.
create or replace function move_client_account(p_from uuid, p_to uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if exists (select 1 from client_accounts where client_id = p_to) then
    delete from client_accounts where client_id = p_from;
  else
    update client_accounts set client_id = p_to where client_id = p_from;
  end if;
end $$;

revoke execute on function client_account_created(uuid) from public, anon;
revoke execute on function reset_client_account(uuid)   from public, anon;
revoke execute on function move_client_account(uuid, uuid) from public, anon;
grant  execute on function client_account_created(uuid) to authenticated;
grant  execute on function reset_client_account(uuid)   to authenticated;
grant  execute on function move_client_account(uuid, uuid) to authenticated;
