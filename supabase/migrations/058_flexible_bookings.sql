-- "Any professional" bookings are flexible (core 1.32.0).
-- A booking made with "Any professional" holds a time slot, not a person. Its services are saved with the
-- tech who got them for now, flagged flexible, and until the visit starts the booking engine may move them to
-- another free tech (e.g. to give a later client the specific tech they asked for, or to keep the calendar
-- packed). Switch: app_settings.flexible_any = 'true' (Online booking -> rules), default OFF.
-- Safe to re-run.

do $mig$
begin
  if to_regclass('public.appointment_items') is null then
    raise notice 'appointment_items missing: skipping 058';
    return;
  end if;
  alter table appointment_items add column if not exists flexible boolean not null default false;
  insert into app_settings (key, value) values ('flexible_any', 'false') on conflict (key) do nothing;
end
$mig$;
