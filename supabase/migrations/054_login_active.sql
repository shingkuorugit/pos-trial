-- 054: owners can deactivate and reactivate a staff login (Admin → Logins & Security → Access).
-- Deactivated = the person can no longer sign in and the database gives them no access, but the
-- login, its role, tech link and history are all kept, so reactivating restores everything.
-- (Removing a login deletes it for good; deactivating is the reversible option.)
-- The API also bans the sign-in at Supabase Auth; this makes the database refuse an already-open
-- session too: app_role() becomes 'inactive', which no policy allows. Safe to re-run.
alter table user_profiles add column if not exists is_active boolean not null default true;

create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from user_profiles where id = auth.uid() and is_active = false) then 'inactive'
    else coalesce((select role from user_profiles where id = auth.uid()), 'tech')
  end
$$;

create or replace function app_tech_id() returns uuid
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from user_profiles where id = auth.uid() and is_active = false) then null
    else coalesce(
      (select tech_id from user_profiles where id = auth.uid()),
      (select id from nail_techs where user_id = auth.uid() limit 1)
    )
  end
$$;
