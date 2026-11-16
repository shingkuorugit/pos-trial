-- ═══════════════════════════════════════════════════════════════════════════
-- 033 — Fresha appointment import (Calendar → Import from Fresha, owner only)
--
--   appointments.fresha_refs  Fresha "Appt. ref." of every row merged into this
--                             appointment, so uploading the same export again
--                             skips bookings already imported.
--   nail_techs.station        The tech's table / chair ("Nail Table 2").
--   setup_review              Things the import filled in automatically that the
--                             owner should check (yellow ⚠ on Techs, Services,
--                             Shifts, Appointment settings) until "Mark as checked".
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

alter table appointments add column if not exists fresha_refs text[];
create index if not exists appointments_fresha_refs_idx
  on appointments using gin (fresha_refs) where fresha_refs is not null;

alter table nail_techs add column if not exists station text;

create table if not exists setup_review (
  area       text primary key check (area in ('techs', 'services', 'shifts', 'booking')),
  items      jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table setup_review enable row level security;
drop policy if exists "owner read"   on setup_review;
drop policy if exists "owner insert" on setup_review;
drop policy if exists "owner update" on setup_review;
drop policy if exists "owner delete" on setup_review;
create policy "owner read"   on setup_review for select to authenticated using (app_is_owner());
create policy "owner insert" on setup_review for insert to authenticated with check (app_is_owner());
create policy "owner update" on setup_review for update to authenticated using (app_is_owner()) with check (app_is_owner());
create policy "owner delete" on setup_review for delete to authenticated using (app_is_owner());
