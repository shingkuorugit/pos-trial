-- ═══════════════════════════════════════════════════════════════════════════
-- 027 — Staff permissions enforced by the database (not just hidden in the app)
-- Safe to run more than once. Needs 026 (roles) first.
--
-- Before this, every logged-in user could read and change every table through
-- the API. Now (owner > manager > receptionist > tech):
--
--   Everyone signed in   read services, techs, shifts, settings, calendar,
--                        clients, gift cards; add/edit clients; redeem gift cards;
--                        create their own slips
--   Nail tech            only sees slips they made or did a service on; can edit
--                        their own slips today/yesterday but never void them;
--                        own appointments, blocks/lunch and single-day shifts only
--   Receptionist +       all slips, all appointments, blocks, staff hours,
--                        daily close, edit log
--   Owner only           payroll, settings, services, techs, closed dates/time off,
--                        deleting clients/gift cards
--
-- The public booking page (api/booking) uses the service role and is not affected.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Helpers (security definer = they read the tables without RLS) ──────────
create or replace function app_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role from user_profiles where id = auth.uid()), 'tech')
$$;

create or replace function app_tech_id() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select tech_id from user_profiles where id = auth.uid()),
    (select id from nail_techs where user_id = auth.uid() limit 1)
  )
$$;

create or replace function app_is_front_desk() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and app_role() in ('receptionist', 'manager', 'owner')
$$;

create or replace function app_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and app_role() = 'owner'
$$;

-- Tech did a service on this slip
create or replace function app_slip_has_my_line(p_slip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from slip_line_items where slip_id = p_slip and tech_id = app_tech_id())
$$;

create or replace function app_can_see_slip(p_slip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_is_front_desk()
      or exists (select 1 from slips where id = p_slip and created_by = auth.uid())
      or app_slip_has_my_line(p_slip)
$$;

-- Techs may change their own slips from today or yesterday (after-midnight grace), not voided ones
create or replace function app_can_edit_slip(p_slip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_is_front_desk()
      or exists (
        select 1 from slips
         where id = p_slip and created_by = auth.uid() and not coalesce(is_voided, false)
           and date >= (now() at time zone 'America/Toronto')::date - 1
      )
$$;

-- Tech has a service in this appointment, or it has no services yet (just being created)
create or replace function app_can_edit_appt(p_appt uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app_is_front_desk()
      or exists (select 1 from appointment_items where appointment_id = p_appt and tech_id = app_tech_id())
      or not exists (select 1 from appointment_items where appointment_id = p_appt)
$$;

-- ── Policy builder: drops every existing policy on a table, then adds new ones ──
create or replace function pg_temp.reset_policies(t text) returns void language plpgsql as $$
declare p record;
begin
  if to_regclass('public.' || t) is null then return; end if;
  execute format('alter table %I enable row level security', t);
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
    execute format('drop policy %I on %I', p.policyname, t);
  end loop;
end $$;

create or replace function pg_temp.pol(t text, name text, cmd text, using_expr text, check_expr text default null)
returns void language plpgsql as $$
begin
  if to_regclass('public.' || t) is null then return; end if;
  execute format('create policy %I on %I for %s to authenticated', name, t, cmd)
    || case when using_expr is not null then format(' using (%s)', using_expr) else '' end
    || case when check_expr is not null then format(' with check (%s)', check_expr) else '' end;
end $$;

-- ── Reference data: everyone reads, owner writes ───────────────────────────
do $$
declare t text;
begin
  foreach t in array array['app_settings', 'settings', 'service_catalog', 'nail_techs', 'tech_services',
                           'discount_presets', 'time_off'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'read',         'select', 'true');
    perform pg_temp.pol(t, 'owner insert', 'insert', null, 'app_is_owner()');
    perform pg_temp.pol(t, 'owner update', 'update', 'app_is_owner()', 'app_is_owner()');
    perform pg_temp.pol(t, 'owner delete', 'delete', 'app_is_owner()');
  end loop;
end $$;

-- ── Regular hours: front desk ──────────────────────────────────────────────
select pg_temp.reset_policies('tech_shift_patterns');
select pg_temp.pol('tech_shift_patterns', 'read',  'select', 'true');
select pg_temp.pol('tech_shift_patterns', 'front desk insert', 'insert', null, 'app_is_front_desk()');
select pg_temp.pol('tech_shift_patterns', 'front desk update', 'update', 'app_is_front_desk()', 'app_is_front_desk()');
select pg_temp.pol('tech_shift_patterns', 'front desk delete', 'delete', 'app_is_front_desk()');

-- ── Single-day shifts and blocked time/lunch: front desk, or a tech for themselves ──
do $$
declare t text;
begin
  foreach t in array array['tech_shift_overrides', 'blocked_times'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'read',   'select', 'true');
    perform pg_temp.pol(t, 'insert', 'insert', null, 'app_is_front_desk() or tech_id = app_tech_id()');
    perform pg_temp.pol(t, 'update', 'update', 'app_is_front_desk() or tech_id = app_tech_id()',
                                               'app_is_front_desk() or tech_id = app_tech_id()');
    perform pg_temp.pol(t, 'delete', 'delete', 'app_is_front_desk() or tech_id = app_tech_id()');
  end loop;
end $$;

-- ── Appointments ───────────────────────────────────────────────────────────
select pg_temp.reset_policies('appointments');
select pg_temp.pol('appointments', 'read',   'select', 'true');
select pg_temp.pol('appointments', 'insert', 'insert', null, 'true');
select pg_temp.pol('appointments', 'update', 'update', 'app_can_edit_appt(id)', 'true');
select pg_temp.pol('appointments', 'delete', 'delete', 'app_can_edit_appt(id)');

select pg_temp.reset_policies('appointment_items');
select pg_temp.pol('appointment_items', 'read',   'select', 'true');
select pg_temp.pol('appointment_items', 'insert', 'insert', null,
  'app_is_front_desk() or tech_id = app_tech_id() or exists (select 1 from appointment_items x where x.appointment_id = appointment_items.appointment_id and x.tech_id = app_tech_id())');
select pg_temp.pol('appointment_items', 'update', 'update', 'app_can_edit_appt(appointment_id)', 'app_can_edit_appt(appointment_id)');
select pg_temp.pol('appointment_items', 'delete', 'delete', 'app_can_edit_appt(appointment_id)');

-- ── Clients and gift cards: everyone uses them at checkout; owner deletes ──
do $$
declare t text;
begin
  foreach t in array array['clients', 'gift_cards'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'read',   'select', 'true');
    perform pg_temp.pol(t, 'insert', 'insert', null, 'true');
    perform pg_temp.pol(t, 'update', 'update', 'true', 'true');
    perform pg_temp.pol(t, 'owner delete', 'delete', 'app_is_owner()');
  end loop;
end $$;

-- ── Slips ──────────────────────────────────────────────────────────────────
select pg_temp.reset_policies('slips');
select pg_temp.pol('slips', 'read', 'select',
  'app_is_front_desk() or created_by = auth.uid() or app_slip_has_my_line(id)');
select pg_temp.pol('slips', 'insert', 'insert', null, 'app_is_front_desk() or created_by = auth.uid()');
-- Techs: own recent slips only, and the result may not be voided (only front desk voids)
select pg_temp.pol('slips', 'update', 'update',
  'app_is_front_desk() or (created_by = auth.uid() and not coalesce(is_voided, false) and date >= (now() at time zone ''America/Toronto'')::date - 1)',
  'app_is_front_desk() or (created_by = auth.uid() and not coalesce(is_voided, false))');
select pg_temp.pol('slips', 'delete', 'delete', 'app_is_front_desk()');

do $$
declare t text;
begin
  foreach t in array array['slip_line_items', 'slip_tips', 'slip_gift_card_sales'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'read',   'select', 'app_can_see_slip(slip_id)');
    perform pg_temp.pol(t, 'insert', 'insert', null, 'app_can_edit_slip(slip_id)');
    perform pg_temp.pol(t, 'update', 'update', 'app_can_edit_slip(slip_id)', 'app_can_edit_slip(slip_id)');
    perform pg_temp.pol(t, 'delete', 'delete', 'app_can_edit_slip(slip_id)');
  end loop;
end $$;

-- Slip edit log: anyone records their own edits; front desk reads
select pg_temp.reset_policies('slip_edit_log');
select pg_temp.pol('slip_edit_log', 'insert', 'insert', null, 'changed_by is null or changed_by = auth.uid()');
select pg_temp.pol('slip_edit_log', 'read',   'select', 'app_is_front_desk()');

-- ── Daily close: front desk ────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['daily_closes', 'daily_close'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'front desk', 'all', 'app_is_front_desk()', 'app_is_front_desk()');
  end loop;
end $$;

-- ── Payroll: owner only ────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['payroll_runs', 'payroll_line_items'] loop
    perform pg_temp.reset_policies(t);
    perform pg_temp.pol(t, 'owner', 'all', 'app_is_owner()', 'app_is_owner()');
  end loop;
end $$;

-- Not changed here: user_profiles (026: read-only, server writes), activity_log
-- (024: owner reads, triggers write), booking_rate_hits (server only).
