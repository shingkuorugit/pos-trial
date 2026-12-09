-- 061: visit stages for the checkout In progress list (core 1.35.0): Arrived (waiting) -> Start (work began) ->
-- Finish (tech done) -> Paid (checkout). Tracking only: none of these change the calendar, status or turns.
--   arrived_at         when the customer started waiting (button "Arrived", Start now or a typed time)
--   service_started_at when the tech began work (button "Start"; 060). Nobody marked it: the scheduled start at checkout
--                      (service_start_marked tells the two apart; reports use only marked starts).
--   service_ended_at   when the tech finished: the Finish button, otherwise checkout.
-- Safe to re-run.

do $mig$
begin
  if to_regclass('public.appointments') is null then
    raise notice 'appointments missing: skipping 061';
    return;
  end if;
  alter table appointments add column if not exists arrived_at timestamptz;
  alter table appointments add column if not exists service_started_at timestamptz;
  alter table appointments add column if not exists service_ended_at timestamptz;
  -- true when staff really pressed the button (vs. filled in by checkout), so reports only trust real times
  alter table appointments add column if not exists service_start_marked boolean not null default false;
  alter table appointments add column if not exists service_end_marked boolean not null default false;
end
$mig$;

-- Replaces the 060 version: also remembers that the start was really marked.
create or replace function set_service_start(p_appointment uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz := coalesce(p_at, now());
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if v_at > now() + interval '1 minute' then raise exception 'The start time cannot be in the future'; end if;
  if v_at < now() - interval '1 day' then raise exception 'That start time is too long ago'; end if;
  update appointments set service_started_at = v_at, service_start_marked = true
   where id = p_appointment and status in ('started', 'arrived', 'booked');
end
$$;
revoke execute on function set_service_start(uuid, timestamptz) from public, anon;
grant  execute on function set_service_start(uuid, timestamptz) to authenticated;

create or replace function set_service_arrived(p_appointment uuid, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_at timestamptz := coalesce(p_at, now());
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if v_at > now() + interval '1 minute' then raise exception 'The time cannot be in the future'; end if;
  if v_at < now() - interval '1 day' then raise exception 'That time is too long ago'; end if;
  update appointments set arrived_at = v_at
   where id = p_appointment and status in ('started', 'arrived', 'booked');
end
$$;
revoke execute on function set_service_arrived(uuid, timestamptz) from public, anon;
grant  execute on function set_service_arrived(uuid, timestamptz) to authenticated;

-- Replaces the 059 version: pressing Finish also marks the visit's end (the latest finish wins).
create or replace function finish_running_items(p_appointment uuid, p_tech uuid, p_source text, p_min_record integer) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_now    timestamptz := date_trunc('minute', now());
  v_start  timestamptz;
  v_end    timestamptz;
  v_names  text;
  v_cust   text;
  v_early  integer;
begin
  select min(start_at), max(end_at), string_agg(service_name, ' · ' order by start_at)
    into v_start, v_end, v_names
    from appointment_items
   where appointment_id = p_appointment and tech_id = p_tech and active
     and start_at <= v_now and end_at > v_now + interval '1 minute';
  if v_start is null then return 0; end if;

  update appointment_items
     set planned_end_at = coalesce(planned_end_at, end_at),
         end_at = greatest(v_now, start_at + interval '1 minute')
   where appointment_id = p_appointment and tech_id = p_tech and active
     and start_at <= v_now and end_at > v_now + interval '1 minute';

  if p_source = 'button' then
    update appointments set service_ended_at = greatest(coalesce(service_ended_at, v_now), v_now), service_end_marked = true where id = p_appointment;
  end if;

  v_early := round(extract(epoch from (v_end - greatest(v_now, v_start + interval '1 minute'))) / 60)::integer;
  if v_early >= greatest(p_min_record, 1) then
    select customer_name into v_cust from appointments where id = p_appointment;
    insert into early_finishes (appointment_id, tech_id, customer_name, service_names, day, planned_start, planned_end, finished_at, minutes_planned, minutes_early, source)
    values (p_appointment, p_tech, v_cust, v_names, (v_now at time zone 'America/Toronto')::date, v_start, v_end, v_now,
            round(extract(epoch from (v_end - v_start)) / 60)::integer, v_early, p_source);
  end if;
  return v_early;
end
$$;
revoke execute on function finish_running_items(uuid, uuid, text, integer) from public, anon, authenticated;

-- Checkout (replaces 060): fills what nobody marked. Start = scheduled start; Finish = checkout, unless Finish was
-- already pressed for everyone who was running (then that time stays).
create or replace function appointment_checked_out(p_appointment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_running boolean;
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from appointments where id = p_appointment and status in ('started', 'arrived', 'booked')) then
    return;
  end if;
  select exists (select 1 from appointment_items where appointment_id = p_appointment and active
                    and start_at <= now() and end_at > now() + interval '1 minute') into v_running;
  update appointments
     set service_started_at = coalesce(service_started_at, (select min(start_at) from appointment_items where appointment_id = p_appointment and active)),
         service_ended_at = case when v_running then now() else coalesce(service_ended_at, now()) end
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
