-- ═══════════════════════════════════════════════════════════════════════════
-- 201 — Walk-in core foundations (big-block checkout)
--
--   nail_techs.has_pin        Readable flag: does this tech have a 4-digit PIN?
--                             (The PIN itself is never readable — see kiosk_secrets.)
--   service_catalog.name_vi   Optional Vietnamese name, shown when the device
--                             language is Vietnamese.
--   kiosk_secrets             Salted hashes of tech PINs and the shared price/
--                             discount access code. RLS on with NO policies:
--                             nobody can read or write it through the API; only
--                             the SECURITY DEFINER functions below touch it.
--   kiosk_set_tech_pin        Owner sets / clears a tech's PIN.
--   kiosk_verify_tech_pin     Front desk checks a PIN (true when the tech has none).
--   kiosk_set_access_code     Owner or manager sets / clears the shared access code.
--   kiosk_verify_access_code  Front desk checks the code (false when none is set).
--   Wrong tries are rate-limited: 5 misses lock that secret for 1 minute.
--
--   app_settings defaults:
--     use_appointments   'true'   owner switch: off hides Calendar, Staff hours,
--                                 Online booking and other booking items
--     kiosk_use_pins     'false'  owner switch: techs must enter their PIN
--     kiosk_undo_minutes '3'      "Undo last sale" window
--     kiosk_access_code_set       'true'/'false', kept by kiosk_set_access_code
--
--   PINs are an on-screen convenience on a shared receptionist login, not a
--   security boundary; the secrets still never leave the database.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

alter table nail_techs      add column if not exists has_pin  boolean not null default false;
alter table service_catalog add column if not exists name_vi  text;

insert into app_settings (key, value) values
  ('use_appointments',        'true'),
  ('kiosk_use_pins',          'false'),
  ('kiosk_undo_minutes',      '3'),
  ('kiosk_access_code_set',   'false')
on conflict (key) do nothing;

create table if not exists kiosk_secrets (
  key          text primary key,            -- 'tech_pin:<tech uuid>' | 'access_code'
  salt         text not null,
  hash         text not null,
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table kiosk_secrets enable row level security;   -- no policies on purpose

-- ── Internals (not callable from the app) ──────────────────────────────────
create or replace function kiosk_hash(p_salt text, p_secret text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(p_salt || ':' || p_secret, 'utf8')), 'hex')
$$;

create or replace function kiosk_store_secret(p_key text, p_secret text) returns void
language plpgsql security definer set search_path = public as $$
declare s text := gen_random_uuid()::text;
begin
  insert into kiosk_secrets (key, salt, hash) values (p_key, s, kiosk_hash(s, p_secret))
  on conflict (key) do update
    set salt = excluded.salt, hash = excluded.hash,
        failed_count = 0, locked_until = null, updated_at = now();
end $$;

-- true = match, false = no secret stored or wrong; raises KIOSK_LOCKED while locked.
create or replace function kiosk_check_secret(p_key text, p_secret text) returns boolean
language plpgsql security definer set search_path = public as $$
declare r kiosk_secrets;
begin
  select * into r from kiosk_secrets where key = p_key for update;
  if not found then return false; end if;
  if r.locked_until is not null and r.locked_until > now() then
    raise exception 'KIOSK_LOCKED: too many wrong tries, wait a minute';
  end if;
  if p_secret is not null and kiosk_hash(r.salt, p_secret) = r.hash then
    update kiosk_secrets set failed_count = 0, locked_until = null where key = p_key;
    return true;
  end if;
  update kiosk_secrets
     set failed_count = case when failed_count + 1 >= 5 then 0 else failed_count + 1 end,
         locked_until = case when failed_count + 1 >= 5 then now() + interval '1 minute' else null end
   where key = p_key;
  return false;
end $$;

revoke all on function kiosk_hash(text, text)         from public, anon, authenticated;
revoke all on function kiosk_store_secret(text, text) from public, anon, authenticated;
revoke all on function kiosk_check_secret(text, text) from public, anon, authenticated;

-- ── Tech PINs ──────────────────────────────────────────────────────────────
-- p_pin = 4 digits to set, null/'' to clear. Owner only.
create or replace function kiosk_set_tech_pin(p_tech uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_owner() then raise exception 'Owner only'; end if;
  if not exists (select 1 from nail_techs where id = p_tech) then raise exception 'Unknown tech'; end if;
  if p_pin is null or p_pin = '' then
    delete from kiosk_secrets where key = 'tech_pin:' || p_tech;
    update nail_techs set has_pin = false where id = p_tech;
  else
    if p_pin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits'; end if;
    perform kiosk_store_secret('tech_pin:' || p_tech, p_pin);
    update nail_techs set has_pin = true where id = p_tech;
  end if;
end $$;

-- Front desk (incl. the shared kiosk login). A tech with no PIN always passes.
create or replace function kiosk_verify_tech_pin(p_tech uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from kiosk_secrets where key = 'tech_pin:' || p_tech) then return true; end if;
  return kiosk_check_secret('tech_pin:' || p_tech, p_pin);
end $$;

-- ── Shared access code (price changes and discounts) ───────────────────────
-- p_code = 4–8 digits to set, null/'' to clear. Owner or manager.
create or replace function kiosk_set_access_code(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or app_role() not in ('owner', 'manager') then
    raise exception 'Owner or manager only';
  end if;
  if p_code is null or p_code = '' then
    delete from kiosk_secrets where key = 'access_code';
    update app_settings set value = 'false' where key = 'kiosk_access_code_set';
  else
    if p_code !~ '^[0-9]{4,8}$' then raise exception 'Code must be 4 to 8 digits'; end if;
    perform kiosk_store_secret('access_code', p_code);
    insert into app_settings (key, value) values ('kiosk_access_code_set', 'true')
    on conflict (key) do update set value = 'true';
  end if;
end $$;

-- False when no code is set (the app then decides what that means).
create or replace function kiosk_verify_access_code(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  return kiosk_check_secret('access_code', p_code);
end $$;

revoke all on function kiosk_set_tech_pin(uuid, text)    from public, anon;
revoke all on function kiosk_verify_tech_pin(uuid, text) from public, anon;
revoke all on function kiosk_set_access_code(text)       from public, anon;
revoke all on function kiosk_verify_access_code(text)    from public, anon;
grant execute on function kiosk_set_tech_pin(uuid, text)    to authenticated;
grant execute on function kiosk_verify_tech_pin(uuid, text) to authenticated;
grant execute on function kiosk_set_access_code(text)       to authenticated;
grant execute on function kiosk_verify_access_code(text)    to authenticated;
