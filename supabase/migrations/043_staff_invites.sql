-- 043: staff logins by email invite (Admin → Logins & Security → Add login → "Email invite").
-- The owner enters name, email, role (+ optional tech profile); the person gets an
-- emailed link, proves they own the address by opening it, and chooses their own
-- password. Only a SHA-256 of the link's token is stored. RLS on with no policies:
-- only the server function api/_lib/staffInvite.mjs (service role) reads or writes.
-- Safe to re-run.
create table if not exists staff_invites (
  id              uuid primary key default gen_random_uuid(),
  token_hash      text not null unique,
  email           text not null,
  name            text not null,
  role            text not null check (role in ('owner', 'manager', 'receptionist', 'tech')),
  tech_id         uuid,
  invited_by      uuid,
  invited_by_name text,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  accepted_at     timestamptz,
  revoked_at      timestamptz
);
create index if not exists staff_invites_email_idx on staff_invites (lower(email));
alter table staff_invites enable row level security;
