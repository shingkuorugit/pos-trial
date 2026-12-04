-- ═══════════════════════════════════════════════════════════════════════════
-- 203 — Owner-only void code for the walk-in checkout (needs 201)
--
--   Cancelling a started service ("In progress" list) and undoing a sale after
--   the free first minute need this code. It is separate from the staff access
--   code (price / discount), so staff who know 1234 still can't void.
--
--   kiosk_set_void_code(code)     Owner only. 4–8 digits; null / '' removes it.
--   kiosk_verify_void_code(code)  Front desk (the shared kiosk login). False when
--                                 none is set. 5 wrong tries lock it for 1 minute.
--   app_settings.kiosk_void_code_set  'true' / 'false' (Admin → Checkout shows it).
--
--   There is NO default void code: until the owner sets one, staff cannot cancel
--   started services or undo sales older than a minute at the checkout.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('kiosk_void_code_set', 'false')
on conflict (key) do nothing;

create or replace function kiosk_set_void_code(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_owner() then raise exception 'Owner only'; end if;
  if p_code is null or p_code = '' then
    delete from kiosk_secrets where key = 'void_code';
    update app_settings set value = 'false' where key = 'kiosk_void_code_set';
  else
    if p_code !~ '^[0-9]{4,8}$' then raise exception 'Code must be 4 to 8 digits'; end if;
    perform kiosk_store_secret('void_code', p_code);
    insert into app_settings (key, value) values ('kiosk_void_code_set', 'true')
    on conflict (key) do update set value = 'true';
  end if;
end $$;

create or replace function kiosk_verify_void_code(p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  return kiosk_check_secret('void_code', p_code);
end $$;

revoke all on function kiosk_set_void_code(text)    from public, anon;
revoke all on function kiosk_verify_void_code(text) from public, anon;
grant execute on function kiosk_set_void_code(text)    to authenticated;
grant execute on function kiosk_verify_void_code(text) to authenticated;
