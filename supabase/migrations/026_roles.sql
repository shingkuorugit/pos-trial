-- ═══════════════════════════════════════════════════════════════════════════
-- 026 — Staff roles: add "receptionist", lock down who can change roles,
-- fix tech links. Safe to run more than once.
--
--  • Roles: owner > manager > receptionist > tech
--  • Logins and roles can now only be changed by the server (/api/users, owner
--    only). Before this, any logged-in user could edit user_profiles directly —
--    including making themselves owner.
--  • Logins linked to a tech profile now also get user_profiles.tech_id (the app
--    reads that one; older logins only had nail_techs.user_id set).
--  • Role changes are recorded in the activity log (needs 024).
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Allow the receptionist role (drop whatever role check exists, add the new one)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'user_profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table user_profiles drop constraint %I', c.conname);
  end loop;
end $$;
alter table user_profiles add constraint user_profiles_role_check
  check (role in ('owner', 'manager', 'receptionist', 'tech'));

-- 2. Backfill tech links the app actually reads
update user_profiles p
   set tech_id = t.id
  from nail_techs t
 where t.user_id = p.id and p.tech_id is null;

-- 3. Only the server may create/change/delete profiles; everyone signed in may read them
drop policy if exists "auth_all" on user_profiles;
drop policy if exists "read profiles" on user_profiles;
create policy "read profiles" on user_profiles for select to authenticated using (true);

-- 4. Activity log can record login/role changes
do $$
begin
  if to_regclass('public.activity_log') is not null then
    alter table activity_log drop constraint if exists activity_log_entity_check;
    alter table activity_log add constraint activity_log_entity_check
      check (entity in ('appointment', 'slip', 'shift', 'user'));
  end if;
end $$;
