-- ═══════════════════════════════════════════════════════════════════════════
--  reset.sql — DANGER: wipes salon DATA. Run ONLY in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════════════════
--
--  This is an operator / "IT" tool. It is NOT reachable from the app and leaves
--  no activity-log trace, because it runs below the app as the Supabase owner.
--  Salon owners never have Supabase access, so this stays invisible to them.
--
--  HOW TO RUN
--    1. Supabase dashboard → SQL editor (signed in as you, the project owner).
--    2. Paste this whole file.
--    3. Uncomment the ONE line marked «CONFIRM» below. Without it the script
--       refuses to run, so it can never go off by accident.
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

-- ── «CONFIRM» — remove the two dashes on the next line to actually run ───────
-- set salon.confirm_reset = 'YES_WIPE';

begin;

-- Safety guard: stops here unless the CONFIRM line above was uncommented.
do $$
begin
  if coalesce(current_setting('salon.confirm_reset', true), '') <> 'YES_WIPE' then
    raise exception
      'Reset blocked. Uncomment the «CONFIRM» line (set salon.confirm_reset = ''YES_WIPE'';) at the top, then run again.';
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
--  To use it: run the section above first, then uncomment and run this block.
--
-- set salon.confirm_reset = 'YES_WIPE';
-- begin;
-- do $$ begin
--   if coalesce(current_setting('salon.confirm_reset', true), '') <> 'YES_WIPE' then
--     raise exception 'Total wipe blocked. Set salon.confirm_reset = ''YES_WIPE'' first.';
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
