-- ═══════════════════════════════════════════════════════════════════════════
-- 205 — Staff recommendation: "Accumulated wait time Minus service time"
--
--   app_settings.tech_suggest_mode   'fair_share' (default — today's behaviour:
--                                    least commission today) or 'wait_time'.
--                                    Chosen in Settings → Turn rotation.
--   slip_line_items.tech_requested   true when the client asked for that tech at
--                                    the walk-in checkout. In wait-time mode a
--                                    requested service costs half its minutes.
--                                    (Appointments already have
--                                    appointment_items.tech_requested.)
--
-- How it works: see client/src/utils/waitTime.mjs.
-- No existing data is changed. Run in the Supabase SQL editor.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('tech_suggest_mode', 'fair_share')
on conflict (key) do nothing;

alter table slip_line_items add column if not exists tech_requested boolean not null default false;
