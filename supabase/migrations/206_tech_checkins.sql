-- ═══════════════════════════════════════════════════════════════════════════
-- 206 — Staff check-in (Today page)
--
-- Used by Staff recommendation → "Accumulated wait time Minus service time"
-- (205). The front desk taps "Check in" when each tech arrives:
--   • wait time starts at the check-in when it's after the scheduled start
--     (checking in early adds nothing — it starts at the scheduled time)
--   • equal wait times go to whoever checked in first
--   • once anyone has checked in today, techs who haven't aren't offered for a
--     service starting now
-- One row per tech per day; checking in again keeps the first time.
-- Front desk (receptionist, manager, owner) can check in or undo; everyone signed in can read.
--
-- No existing data is changed. Run in the Supabase SQL editor, after 205.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists tech_checkins (
  tech_id        uuid not null references nail_techs(id) on delete cascade,
  date           date not null,
  checked_in_at  timestamptz not null default now(),
  checked_in_by  uuid references auth.users(id) default auth.uid(),
  primary key (tech_id, date)
);
alter table tech_checkins enable row level security;

drop policy if exists "checkins_read"   on tech_checkins;
drop policy if exists "checkins_insert" on tech_checkins;
drop policy if exists "checkins_delete" on tech_checkins;
create policy "checkins_read"   on tech_checkins for select to authenticated using (true);
create policy "checkins_insert" on tech_checkins for insert to authenticated with check (app_is_front_desk());
create policy "checkins_delete" on tech_checkins for delete to authenticated using (app_is_front_desk());
