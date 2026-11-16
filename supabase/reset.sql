-- ═══════════════════════════════════════════════════════════════════════════
--  reset.sql — DANGER: wipes salon DATA. Run ONLY in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════════════════
--
--  This is an operator / "IT" tool. It is NOT reachable from the app and leaves
--  no activity-log trace, because it runs below the app as the Supabase owner.
--  Salon owners never have Supabase access, so this stays invisible to them.
--
--  WHICH SALON DOES IT WIPE?
--    Only the ONE Supabase project whose SQL editor you paste it into. Each
--    salon (and core) has its own separate Supabase database — this script
--    cannot reach any other. Core, Salon A and Salon B are never touched by a
--    run in Salon C. The repo has nothing to do with it; the open SQL editor's
--    project does.
--
--    Guard against a wrong-project mistake: you must type THIS salon's exact
--    name below, and the script checks it against the database. If you're
--    accidentally connected to a different salon, the name won't match and it
--    refuses to run.
--
--  HOW TO RUN
--    1. Supabase dashboard of the salon you mean → SQL editor (signed in as you).
--    2. Paste this whole file.
--    3. On the «CONFIRM» line below, remove the two dashes AND replace the text
--       with this salon's exact name (Admin → Settings → salon name).
--    4. Run. Everything is in one transaction: it all happens or nothing does.
--
--  WHAT IT DOES (default: "clean slate, keep my setup")
--    Clears every transactional record — slips, appointments, clients, payroll,
--    daily close, gift cards, activity log, client accounts, rate limits.
--    KEEPS your configuration — techs, services, tech↔service links, schedules,
--    settings (tax rate, booking rules), discount presets, and all staff logins.
--    Result: a salon ready to open for business again with its setup intact.
--
--  For a TOTAL wipe (back to a brand-new database, including techs, services,
--  settings and every login) see the clearly-marked block at the bottom.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── «CONFIRM» — uncomment and set to THIS salon's exact name to run ──────────
-- set salon.confirm_reset = 'Type this salon''s exact name here';

begin;

-- Safety guard: the name you typed must match this database's salon_name.
-- Blocks an accidental run against the wrong Supabase project.
do $$
declare
  typed text := nullif(current_setting('salon.confirm_reset', true), '');
  actual text := (select value from app_settings where key = 'salon_name');
begin
  if typed is null then
    raise exception
      'Reset blocked. Uncomment the «CONFIRM» line at the top and set it to this salon''s exact name (Admin → Settings).';
  end if;
  if actual is null then
    raise exception 'Reset blocked. This database has no salon_name set, so the safety check can''t confirm which salon this is.';
  end if;
  if lower(btrim(typed)) <> lower(btrim(actual)) then
    raise exception
      'Reset blocked. You typed "%" but this database is "%". Wrong Supabase project? Nothing was changed.', typed, actual;
  end if;
end $$;

-- ── Clear transactional data (keeps techs, services, settings, schedules, logins)
-- One TRUNCATE so foreign-key order doesn't matter; CASCADE covers child rows.
truncate table
  slips,
  slip_line_items,
  slip_tips,
  slip_edit_log,
  slip_gift_card_sales,
  gift_cards,
  daily_close,
  daily_closes,
  payroll_runs,
  payroll_line_items,
  appointments,
  appointment_items,
  blocked_times,
  clients,
  client_accounts,
  client_sessions,
  booking_rate_hits,
  setup_review,
  activity_log
restart identity cascade;

-- ── Optional: also reset schedules back to empty (techs themselves are kept).
--    Uncomment if a fresh start should forget everyone's working hours too.
-- truncate table tech_shift_patterns, tech_shift_overrides, time_off restart identity cascade;

commit;

-- ═══════════════════════════════════════════════════════════════════════════
--  TOTAL WIPE — back to a brand-new database (optional, rarely wanted)
-- ═══════════════════════════════════════════════════════════════════════════
--  Deletes your configuration AND every login, including your own. After this
--  the salon has no techs, no services, no settings and no users — you must
--  recreate the first owner login (Supabase → Authentication, then insert a
--  matching user_profiles row, or re-run your first-run setup).
--
--  NOTE: this clears app_settings, which holds salon_name — so run it AFTER the
--  section above (whose name check still works), in the same SQL editor tab.
--
-- set salon.confirm_reset = 'Type this salon''s exact name here';
-- begin;
-- do $$
-- declare
--   typed text := nullif(current_setting('salon.confirm_reset', true), '');
--   actual text := (select value from app_settings where key = 'salon_name');
-- begin
--   if typed is null or actual is null or lower(btrim(typed)) <> lower(btrim(actual)) then
--     raise exception 'Total wipe blocked: salon name did not match this database.';
--   end if;
-- end $$;
-- truncate table
--   tech_services, tech_shift_patterns, tech_shift_overrides, time_off,
--   nail_techs, service_catalog, discount_presets,
--   settings, app_settings
-- restart identity cascade;
-- -- This removes ALL staff logins, including yours:
-- truncate table auth.users cascade;   -- cascades to user_profiles
-- commit;
