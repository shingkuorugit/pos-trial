-- 047: one-time codes / links for client accounts: verify an email (6-digit code), change an
-- email (6-digit code sent to the NEW address) and reset a forgotten password (emailed link).
-- Only a SHA-256 of the code / token is stored. RLS on with no policies: only the public booking
-- API (service role) reads or writes it. Safe to re-run.
create table if not exists client_email_tokens (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references client_accounts(id) on delete cascade,
  purpose     text not null check (purpose in ('verify', 'change', 'reset')),
  email       text not null,                 -- the address the message was sent to
  secret_hash text not null,
  attempts    integer not null default 0,    -- wrong codes tried (max 5)
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index if not exists client_email_tokens_account_idx on client_email_tokens (account_id, purpose, created_at desc);
create index if not exists client_email_tokens_hash_idx on client_email_tokens (secret_hash);
alter table client_email_tokens enable row level security;
