-- ═══════════════════════════════════════════════════════════════════════════
-- Copy a salon's menu (and optionally more) into another database
--
-- Use it to give a new project (e.g. the walk-in version of a salon) the same
-- SERVICES as an existing one — the big job. Staff, hours and settings are quick
-- to enter by hand, so by default they are not copied.
--
-- PART A1 (default)  services only: categories, services (names, prices, lengths,
--                    quick prices, descriptions, photo links), add-on rules and
--                    exclusions, and the saved category order.
-- PART A2 (optional) everything: A1 plus all settings, nail techs, who-does-what,
--                    regular hours, discount presets and upcoming closed dates.
-- Never copied: clients, slips, appointments, payroll, daily closes, gift cards,
--   staff logins (create them again in Admin → Logins) or checkout codes / PINs.
-- Photos stay as links to the OLD project's storage: they keep working while the
--   old project exists; re-upload them later to be independent.
--
-- STEP 1 — in the OLD project's SQL editor run PART A1 (or A2). It returns ONE cell
--          of text: click the cell and copy its whole content.
-- STEP 2 — in the NEW project (already set up with setup.sql) run PART B with that
--          text pasted between the two $json$ markers.
-- Safe to re-run: rows already present are skipped (settings are overwritten).
-- Services copied without staff: a tech with no "who does it" ticks yet can do every
--   service at the walk-in checkout; set the ticks later on each tech's profile.
-- ═══════════════════════════════════════════════════════════════════════════


-- ─────────────────────────── PART A1 — services only (old project) ───────────────────────────
select jsonb_build_object(
  'app_settings',                   (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app_settings t where t.key = 'booking_category_order'),
  'service_categories',             (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from service_categories t),
  'service_catalog',                (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from service_catalog t),
  'main_category_addons',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from main_category_addons t),
  'main_category_addon_exclusions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from main_category_addon_exclusions t)
)::text as copy_this_whole_cell;


-- ─────────────────────── PART A2 — everything (old project, instead of A1) ───────────────────────
select jsonb_build_object(
  'app_settings',                   (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from app_settings t
                                      where t.key not like 'kiosk\_%' and t.key not in ('use_appointments', 'booking_enabled')),
  'service_categories',             (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from service_categories t),
  'service_catalog',                (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from service_catalog t),
  'main_category_addons',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from main_category_addons t),
  'main_category_addon_exclusions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from main_category_addon_exclusions t),
  'nail_techs',                     (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' - 'has_pin'), '[]') from nail_techs t),
  'tech_services',                  (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from tech_services t),
  'tech_shift_patterns',            (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from tech_shift_patterns t),
  'discount_presets',               (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from discount_presets t),
  'time_off',                       (select coalesce(jsonb_agg(to_jsonb(t) - 'created_by'), '[]') from time_off t where t.end_date >= current_date)
)::text as copy_this_whole_cell;


-- ─────────────────────────────── PART B (new project) ───────────────────────────────
-- Paste the copied text between the $json$ markers below (replace PASTE_HERE), then run.
-- (Works for both A1 and A2: tables missing from the copied text are simply skipped.)
do $import$
declare
  d jsonb := $json$PASTE_HERE$json$;
  t text;
  n int;
  cols text;
begin
  -- Copy every key the old row has that this table also has; missing columns keep their defaults.
  for t in select unnest(array[
    'service_categories', 'service_catalog', 'main_category_addons', 'main_category_addon_exclusions',
    'nail_techs', 'tech_services', 'tech_shift_patterns', 'discount_presets', 'time_off'
  ]) loop
    if jsonb_array_length(coalesce(d -> t, '[]')) = 0 then continue; end if;
    select string_agg(quote_ident(c.column_name), ', ') into cols
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = t
       and exists (select 1 from jsonb_object_keys(d -> t -> 0) k where k = c.column_name);
    execute format('insert into %I (%s) select %s from jsonb_populate_recordset(null::%I, $1) on conflict do nothing', t, cols, cols, t)
      using d -> t;
    get diagnostics n = row_count;
    raise notice '% : % row(s) added', t, n;
  end loop;

  -- Settings: overwrite this project's defaults with the old project's values.
  insert into app_settings (key, value)
  select r.key, r.value from jsonb_populate_recordset(null::app_settings, coalesce(d -> 'app_settings', '[]')) r
  on conflict (key) do update set value = excluded.value;
  get diagnostics n = row_count;
  raise notice 'app_settings : % row(s) written', n;
end
$import$;
