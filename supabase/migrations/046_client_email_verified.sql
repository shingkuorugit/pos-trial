-- 046: "Verified email" for client online accounts.
-- An account made from an emailed invite link (client_invites) is verified by the link itself:
-- only the owner of that inbox could have opened it. Self-made accounts (booking ID) stay
-- unverified until email verification exists. Reset login deletes the account, so it also
-- drops the verified mark. Safe to re-run.
alter table client_accounts add column if not exists email_verified_at timestamptz;

-- Accounts that were created from an invite sent to the same address
update client_accounts a set email_verified_at = i.used_at
  from client_invites i
 where a.email_verified_at is null
   and i.client_id = a.client_id and i.used_at is not null
   and lower(i.email) = lower(a.email);

-- Which clients have a verified email? Front desk only (powers the green "Verified email" tag).
create or replace function client_verified_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select a.client_id from client_accounts a
   where a.email_verified_at is not null and app_is_front_desk()
$$;
revoke execute on function client_verified_ids() from public, anon;
grant  execute on function client_verified_ids() to authenticated;
