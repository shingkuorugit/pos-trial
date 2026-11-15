-- ═══════════════════════════════════════════════════════════════════════════
-- 030 — Client change requests. When a booking can no longer be changed
-- online (inside the cancel cutoff), the client can send a short message from
-- /book/manage ("move to 3pm", "cancel", ...). It shows in the staff bell until
-- the front desk calls the client and marks it handled.
-- Written only by the public booking API (service role) and by staff.
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

alter table appointments add column if not exists change_request            text;
alter table appointments add column if not exists change_requested_at       timestamptz;
alter table appointments add column if not exists change_request_handled_at timestamptz;
alter table appointments add column if not exists change_request_handled_by uuid references auth.users(id) on delete set null;

-- Open requests (for the staff bell)
create index if not exists appointments_open_change_request_idx
  on appointments (change_requested_at)
  where change_request is not null and change_request_handled_at is null;
