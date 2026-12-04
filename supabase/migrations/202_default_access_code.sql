-- ═══════════════════════════════════════════════════════════════════════════
-- 202 — Starting access code 1234 for the walk-in checkout (needs 201)
--
--   A new salon gets the price/discount access code 1234, so Change price and
--   Discount work out of the box. Admin → Checkout shows a reminder to change it
--   while app_settings.kiosk_access_code_default = 'true'; setting or removing
--   the code (kiosk_set_access_code) turns the reminder off.
--
--   Seeded only once per database (marker kiosk_default_code_seeded), and only
--   when no code exists — re-running never brings back 1234 after the owner
--   changed or removed it.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('kiosk_access_code_default', 'false')
on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from app_settings where key = 'kiosk_default_code_seeded') then
    if not exists (select 1 from kiosk_secrets where key = 'access_code') then
      perform kiosk_store_secret('access_code', '1234');
      update app_settings set value = 'true' where key in ('kiosk_access_code_set', 'kiosk_access_code_default');
    end if;
    insert into app_settings (key, value) values ('kiosk_default_code_seeded', 'true');
  end if;
end $$;

-- Same as 201, plus: any change by the owner/manager ends the "still 1234" reminder.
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
  insert into app_settings (key, value) values ('kiosk_access_code_default', 'false')
  on conflict (key) do update set value = 'false';
end $$;

revoke all on function kiosk_set_access_code(text) from public, anon;
grant execute on function kiosk_set_access_code(text) to authenticated;
