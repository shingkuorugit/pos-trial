-- 045: a client's phone and email can't be quietly overwritten once they are on file.
--  * blank -> anything: anyone signed in may add it
--  * phone or email already filled: only the OWNER may change it
--  * email of a client who has an online account: nobody may change it (it is their login;
--    staff use "Reset login" first). Changing an email also switches off marketing consent,
--    because consent was given for the old address (CASL).
-- Server-side calls with the service role (public booking API) have no auth.uid() and are not
-- blocked. Safe to re-run.
create or replace function clients_contact_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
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
    if not app_is_owner() then
      raise exception 'Only the owner can change an email that is already on file.';
    end if;
    new.marketing_opt_in := false;
  end if;

  if v_old_phone <> '' and v_new_phone <> v_old_phone and not app_is_owner() then
    raise exception 'Only the owner can change a phone number that is already on file.';
  end if;
  return new;
end $$;

drop trigger if exists clients_contact_lock on clients;
create trigger clients_contact_lock before update of phone, email on clients
  for each row execute function clients_contact_lock();
