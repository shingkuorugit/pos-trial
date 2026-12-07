-- 050: front desk can correct a client's email when the client has no online account.
-- 045 let only the OWNER change an email already on file. Many new customers give a throwaway
-- address and later give the real one at the desk, so the receptionist / manager may now change it
-- too, as long as the client has NO online account (so nothing is verified and nobody's login
-- changes). Everything else from 045 stays:
--  * email of a client with an online account: nobody (staff "Reset login" first)
--  * a changed email switches marketing consent off (consent was for the old address)
--  * a phone number already on file: owner only
--  * techs can never change a filled email
-- Every email change is written to the owner's Staff Activity log (entity 'client').
-- Service-role calls (public booking API) are not blocked. Safe to re-run.
do $$
begin
  if to_regclass('public.activity_log') is not null then
    alter table activity_log drop constraint if exists activity_log_entity_check;
    alter table activity_log add constraint activity_log_entity_check
      check (entity in ('appointment', 'slip', 'shift', 'user', 'export', 'login', 'client'));
  end if;
end $$;

create or replace function clients_contact_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  v_old_email text := lower(btrim(coalesce(old.email, '')));
  v_new_email text := lower(btrim(coalesce(new.email, '')));
  v_old_phone text := regexp_replace(coalesce(old.phone, ''), '\D', '', 'g');
  v_new_phone text := regexp_replace(coalesce(new.phone, ''), '\D', '', 'g');
begin
  if auth.uid() is null then return new; end if;

  if v_old_email <> '' and v_new_email <> v_old_email then
    if to_regclass('public.client_accounts') is not null
       and exists (select 1 from client_accounts where client_id = old.id) then
      raise exception 'This client has an online account, so their email cannot be changed. Reset their login first.';
    end if;
    if not app_is_front_desk() then
      raise exception 'Only front desk staff can change an email that is already on file.';
    end if;
    new.marketing_opt_in := false;
    if to_regclass('public.activity_log') is not null then
      select * into a from activity_actor();
      insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, customer_name)
      values (a.actor_id, a.actor_name, a.actor_kind, 'client', old.id, 'email_changed', nullif(old.email, ''), nullif(new.email, ''), old.name);
    end if;
  end if;

  if v_old_phone <> '' and v_new_phone <> v_old_phone and not app_is_owner() then
    raise exception 'Only the owner can change a phone number that is already on file.';
  end if;
  return new;
end $$;
