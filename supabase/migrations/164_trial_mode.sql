-- ═══════════════════════════════════════════════════════════════════════════
-- 064 — Trial salon mode: one-button factory reset (only on a TRIAL database)
--
--   trial_config            One row. enabled = false everywhere except a database IT
--                           turns into a trial with trial_enable() (SQL editor only,
--                           see supabase/enable_trial.sql). RLS on, no policies: no
--                           app user, not even an owner, can change it.
--   is_trial_salon()        Lets the app know whether to show the reset card.
--   trial_factory_reset()   Owner-only AND only while enabled: wipes ALL salon data
--                           (slips, appointments, clients, payroll, closes, the menu,
--                           staff hours, settings, codes), keeps the logins, then
--                           puts back the demo set-up: techs TECH A-D with Mon-Sun
--                           10:00-19:00 hours and default settings.
--   trial_enable(name)      IT-only. Name must match salon_name (wrong-project guard).
--                           Does NOT wipe anything; only switches the mode on and adds
--                           the four demo techs if the salon has no techs yet.
--
--   On a normal salon trial_config.enabled stays false, so trial_factory_reset()
--   refuses to run, and nobody in the app can turn it on.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists trial_config (
  singleton boolean primary key default true check (singleton),
  enabled   boolean not null default false
);
insert into trial_config (singleton, enabled) values (true, false) on conflict (singleton) do nothing;
alter table trial_config enable row level security;   -- no policies on purpose

create or replace function is_trial_salon() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from trial_config where singleton), false)
$$;

-- ── The demo set-up: four techs with hours, default settings ────────────────
create or replace function trial_seed_defaults() returns void
language plpgsql security definer set search_path = public as $$
declare
  names  text[] := array['TECH A', 'TECH B', 'TECH C', 'TECH D'];
  colors text[] := array['#fbcfe8', '#bfdbfe', '#bbf7d0', '#fde68a'];
  i int;
  tid uuid;
begin
  for i in 1..4 loop
    insert into nail_techs (name, commission_pct, is_active, sort_order, calendar_color, bookable_online)
    values (names[i], 0.45, true, i, colors[i], true)
    returning id into tid;
    -- Mon-Sun 10:00-19:00, repeating every week (shift shape: { week, day 1-7, start, end })
    insert into tech_shift_patterns (tech_id, start_date, repeat_weeks, shifts)
    values (tid, current_date - 30, 1,
      (select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'start', '10:00', 'end', '19:00') order by d) from generate_series(1, 7) d));
  end loop;
end $$;

create or replace function trial_default_settings() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into app_settings (key, value) values
    ('tax_rate', '0.13'), ('salon_name', 'Trial Salon'), ('currency', 'CAD'),
    ('credit_surcharge_mode', 'percent'), ('credit_surcharge_value', '0'), ('cash_discount_pct', '0'), ('till_float', '150'),
    ('booking_enabled', 'false'), ('booking_slot_interval_min', '15'), ('booking_min_notice_min', '120'),
    ('booking_max_advance_days', '60'), ('booking_cancel_cutoff_hours', '24'), ('booking_approval_threshold', '0'),
    ('booking_max_group_size', '4'), ('booking_email_confirmations', 'false'),
    ('booking_category_order', '[]'), ('notify_emails', '[]'), ('client_emails_disabled', 'true'), ('flexible_any', 'false'),
    ('use_appointments', 'true'), ('kiosk_use_pins', 'false'), ('kiosk_undo_minutes', '3'),
    ('kiosk_access_code_set', 'false'), ('kiosk_access_code_default', 'false'), ('kiosk_void_code_set', 'false'),
    ('tech_suggest_mode', 'fair_share'),
    ('walkin_enabled', 'true')                       -- the trial is for demoing the walk-in checkout
  on conflict (key) do update set value = excluded.value;
  -- Default shared access code 1234, as on a fresh salon (change it in Admin → Checkout)
  if to_regprocedure('kiosk_store_secret(text,text)') is not null then
    perform kiosk_store_secret('access_code', '1234');
    update app_settings set value = 'true' where key in ('kiosk_access_code_set', 'kiosk_access_code_default', 'kiosk_default_code_seeded');
    insert into app_settings (key, value) values ('kiosk_default_code_seeded', 'true') on conflict (key) do nothing;
  end if;
end $$;

-- ── Owner presses the button ────────────────────────────────────────────────
create or replace function trial_factory_reset() returns text
language plpgsql security definer set search_path = public as $$
declare
  t text;
  wipe text[] := array[
    -- sales & bookings
    'slips', 'slip_line_items', 'slip_tips', 'slip_edit_log', 'slip_gift_card_sales', 'gift_cards',
    'daily_close', 'daily_closes', 'payroll_runs', 'payroll_line_items',
    'appointments', 'appointment_items', 'blocked_times', 'early_finishes', 'tech_checkins',
    -- clients & their online accounts
    'clients', 'client_accounts', 'client_sessions', 'client_email_tokens', 'client_invites', 'client_marketing_tokens', 'email_campaigns',
    -- logs, limits, pending staff invites
    'booking_rate_hits', 'setup_review', 'activity_log', 'staff_devices', 'staff_invites', 'staff_reset_links',
    -- the menu, hours and settings
    'tech_services', 'tech_shift_patterns', 'tech_shift_overrides', 'time_off',
    'service_catalog', 'service_categories', 'main_category_addons', 'main_category_addon_exclusions', 'service_addons',
    'discount_presets', 'kiosk_secrets', 'app_settings'];
begin
  if not app_is_owner() then raise exception 'Only an owner can reset the trial.'; end if;
  if not is_trial_salon() then raise exception 'This is not a trial salon, nothing was reset.'; end if;

  foreach t in array wipe loop
    if to_regclass('public.' || t) is not null then
      execute format('truncate table %I restart identity cascade', t);
    end if;
  end loop;

  -- Techs are referenced by logins (no cascade there). Remember who was linked to which tech NAME,
  -- unlink, replace the techs, then link them again to the new tech with the same name (TECH A-D).
  create temp table _tech_links on commit drop as
    select p.id as uid, t.name from user_profiles p join nail_techs t on t.id = p.tech_id;
  update user_profiles set tech_id = null where tech_id is not null;
  delete from nail_techs where true;   -- Supabase refuses a DELETE/UPDATE with no WHERE when called from the app

  perform trial_default_settings();
  perform trial_seed_defaults();

  update user_profiles p set tech_id = n.id
    from _tech_links l join nail_techs n on n.name = l.name where p.id = l.uid;
  update nail_techs n set user_id = l.uid
    from _tech_links l where n.name = l.name;
  return 'Trial reset: all data cleared, TECH A-D restored.';
end $$;

-- ── IT turns a database into a trial (SQL editor only) ─────────────────────
create or replace function trial_enable(p_salon_name text) returns text
language plpgsql security definer set search_path = public as $$
declare actual text := (select value from app_settings where key = 'salon_name');
begin
  if actual is null or p_salon_name is null or lower(btrim(p_salon_name)) <> lower(btrim(actual)) then
    raise exception 'Name "%" does not match this database ("%"). Wrong Supabase project? Trial mode was NOT enabled.', p_salon_name, coalesce(actual, '(no salon_name set)');
  end if;
  update trial_config set enabled = true where singleton;
  if not exists (select 1 from nail_techs) then perform trial_seed_defaults(); end if;
  return format('Trial mode is ON for "%s". Owners now see the factory-reset card in Admin → Settings.', actual);
end $$;

revoke all on function trial_seed_defaults()     from public, anon, authenticated;
revoke all on function trial_default_settings()  from public, anon, authenticated;
revoke all on function trial_enable(text)        from public, anon, authenticated;
revoke all on function trial_factory_reset()     from public, anon;
revoke all on function is_trial_salon()          from public, anon;
grant execute on function trial_factory_reset()  to authenticated;
grant execute on function is_trial_salon()       to authenticated;
