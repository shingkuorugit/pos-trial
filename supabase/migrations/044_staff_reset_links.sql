-- 044: "Send reset link" for staff passwords (Admin → Logins & Security → key icon).
-- The OWNER presses the button; the link is emailed to the address the login
-- already has, works once for 1 hour, and lets that person choose a new password.
-- There is no public "forgot password" form. Only a SHA-256 of the token is stored.
-- RLS on with no policies: only the server (api/_lib/staffInvite.mjs, service role) uses it.
-- Safe to re-run.
create table if not exists staff_reset_links (
  id              uuid primary key default gen_random_uuid(),
  token_hash      text not null unique,
  user_id         uuid not null,
  email           text not null,
  created_by      uuid,
  created_by_name text,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  used_at         timestamptz,
  revoked_at      timestamptz
);
create index if not exists staff_reset_links_user_idx on staff_reset_links (user_id);
alter table staff_reset_links enable row level security;
