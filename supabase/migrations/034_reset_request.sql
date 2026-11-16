-- ═══════════════════════════════════════════════════════════════════════════
-- 034 — Two-party salon data reset (IT arms, owner approves)
--
--   reset_requests        A pending/done/cancelled request to wipe THIS salon's
--                         transactional data. IT inserts a pending row from the
--                         Supabase SQL editor (supabase/reset.sql → arm_salon_reset);
--                         nothing is deleted yet.
--   arm_salon_reset()     IT-only (SQL editor): checks the typed salon name
--                         matches this database, then creates the pending request.
--   run_approved_reset()  Owner-only (app): with a pending request, wipes the
--                         salon's data and marks the request done.
--   reject_reset()        Owner-only: cancels a pending request.
--
--   So a wipe needs TWO parties: IT arms it below the app, a salon owner accepts
--   it inside their own Admin page. Arming the wrong salon shows no banner in the
--   intended salon (a red flag) and a rejectable one in the wrong salon.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists reset_requests (
  id           uuid primary key default gen_random_uuid(),
  scope        text not null default 'data' check (scope in ('data')),
  note         text,
  status       text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  requested_at timestamptz not null default now(),
  decided_by   uuid,
  decided_at   timestamptz
);

-- At most one pending request at a time.
create unique index if not exists reset_requests_one_pending
  on reset_requests (status) where status = 'pending';

alter table reset_requests enable row level security;
-- Owners can see the pending request (to show the banner). All writes go through
-- the SECURITY DEFINER functions below (or IT in the SQL editor), never direct.
drop policy if exists "owner read" on reset_requests;
create policy "owner read" on reset_requests for select to authenticated using (app_is_owner());

-- ── IT arms a reset (Supabase SQL editor) ───────────────────────────────────
-- Verifies the typed name matches this database's salon_name, so arming the
-- wrong Supabase project is refused. Replaces any stale pending request.
create or replace function arm_salon_reset(p_salon_name text, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  actual text := (select value from app_settings where key = 'salon_name');
begin
  if actual is null then
    raise exception 'No salon_name is set on this database — cannot confirm which salon this is.';
  end if;
  if p_salon_name is null or lower(btrim(p_salon_name)) <> lower(btrim(actual)) then
    raise exception 'Name "%" does not match this database ("%"). Wrong Supabase project? Nothing was armed.', p_salon_name, actual;
  end if;
  update reset_requests set status = 'cancelled', decided_at = now() where status = 'pending';
  insert into reset_requests (scope, note) values ('data', p_note);
  return format('Armed a data reset for "%s". A salon owner must now approve it in Admin → Settings.', actual);
end $$;

-- ── Owner approves, in the app ──────────────────────────────────────────────
-- Wipes transactional data; keeps techs, services, settings, schedules, logins.
create or replace function run_approved_reset()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  req uuid := (select id from reset_requests where status = 'pending' order by requested_at desc limit 1);
begin
  if not app_is_owner() then raise exception 'Only an owner can approve a reset.'; end if;
  if req is null then raise exception 'There is no reset to approve.'; end if;

  truncate table
    slips, slip_line_items, slip_tips, slip_edit_log, slip_gift_card_sales,
    gift_cards, daily_close, daily_closes, payroll_runs, payroll_line_items,
    appointments, appointment_items, blocked_times,
    clients, client_accounts, client_sessions,
    booking_rate_hits, setup_review, activity_log
  restart identity cascade;

  -- reset_requests is NOT truncated, so this row survives as the record of the wipe.
  update reset_requests set status = 'done', decided_by = auth.uid(), decided_at = now() where id = req;
  return true;
end $$;

-- ── Owner rejects a pending request ─────────────────────────────────────────
create or replace function reject_reset()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not app_is_owner() then raise exception 'Only an owner can reject a reset.'; end if;
  update reset_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where status = 'pending';
  return found;
end $$;

-- arm_salon_reset is IT-only: no app user may call it (SQL editor runs as owner/postgres).
revoke execute on function arm_salon_reset(text, text) from public, anon, authenticated;
revoke execute on function run_approved_reset()        from public, anon;
revoke execute on function reject_reset()              from public, anon;
grant  execute on function run_approved_reset()        to authenticated;
grant  execute on function reject_reset()              to authenticated;
