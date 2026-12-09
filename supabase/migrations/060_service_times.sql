-- 060: actual service times, for tracking appointment lengths (core 1.34.0).
-- "Arrived" on the checkout In progress list records when the service really started (Start now, or a typed time).
-- It changes nothing else: no status change, no calendar change. If nobody pressed it by checkout, the scheduled start is
-- used. Checkout records the end time. Lengths = service_ended_at - service_started_at. Safe to re-run.

do $mig$
begin
  if to_regclass('public.appointments') is null then
    raise notice 'appointments missing: skipping 060';
    return;
  end if;
  alter table appointments add column if not exists service_started_at timestamptz;
  alter table appointments add column if not exists service_ended_at timestamptz;
end
$mig$;

-- Front desk: set the real start of a visit (null = now). Not in the future, not older than a day.
create or replace function set_service_start(p_appointment uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz := coalesce(p_at, now());
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if v_at > now() + interval '1 minute' then raise exception 'The start time cannot be in the future'; end if;
  if v_at < now() - interval '1 day' then raise exception 'That start time is too long ago'; end if;
  update appointments set service_started_at = v_at
   where id = p_appointment and status in ('started', 'arrived', 'booked');
end
$$;
revoke execute on function set_service_start(uuid, timestamptz) from public, anon;
grant  execute on function set_service_start(uuid, timestamptz) to authenticated;

-- Checkout / payment (replaces the 059 version): also fills in the start (scheduled start if nobody marked it) and the end.
create or replace function appointment_checked_out(p_appointment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from appointments where id = p_appointment and status in ('started', 'arrived', 'booked')) then
    return;
  end if;
  update appointments
     set service_started_at = coalesce(service_started_at, (select min(start_at) from appointment_items where appointment_id = p_appointment and active)),
         service_ended_at = now()
   where id = p_appointment;
  for r in select distinct tech_id from appointment_items
            where appointment_id = p_appointment and active
              and start_at <= now() and end_at > now() + interval '1 minute'
  loop
    perform finish_running_items(p_appointment, r.tech_id, 'checkout', 5);
  end loop;
end
$$;
revoke execute on function appointment_checked_out(uuid) from public, anon;
grant  execute on function appointment_checked_out(uuid) to authenticated;
