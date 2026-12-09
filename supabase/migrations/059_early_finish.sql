-- 059: "Tech finished" + checkout as the finish time, and the Early finishes report (core 1.33.0).
-- A service that ends before its booked time now ends at that moment, so the tech's time opens up at once
-- (online booking, Book a time and walk-in all read item times):
--   * "Tech finished" on the checkout In progress list (tech_finished_early), or
--   * if nobody pressed it, when the customer is checked out / paid (appointment_checked_out) — checkout is the finish time.
-- The booked end is kept in appointment_items.planned_end_at: wait-time turns (utils/dayLoad.mjs) are still counted
-- from the PLANNED length, so finishing early never earns a tech extra turn priority.
-- Each early finish is recorded in early_finishes for Reports → Early finishes (owner-only read; nobody writes
-- except the functions below). The button records any early finish (1+ minute); a checkout records only when it is
-- 5+ minutes before the booked end (the time is still freed either way). Safe to re-run.

do $mig$
begin
  if to_regclass('public.appointment_items') is null then
    raise notice 'appointment_items missing: skipping 059';
    return;
  end if;

  alter table appointment_items add column if not exists planned_end_at timestamptz;

  create table if not exists early_finishes (
    id              uuid primary key default gen_random_uuid(),
    appointment_id  uuid references appointments(id) on delete set null,
    tech_id         uuid not null references nail_techs(id),
    customer_name   text,
    service_names   text,
    day             date not null,                       -- salon date (America/Toronto)
    planned_start   timestamptz not null,
    planned_end     timestamptz not null,
    finished_at     timestamptz not null,
    minutes_planned integer not null,
    minutes_early   integer not null,
    source          text not null default 'button',      -- 'button' (Tech finished) | 'checkout'
    recorded_by     uuid default auth.uid()
  );
  create index if not exists early_finishes_day_idx on early_finishes (day);
  create index if not exists early_finishes_tech_idx on early_finishes (tech_id);
  alter table early_finishes enable row level security;

  drop policy if exists early_finishes_read on early_finishes;
  create policy early_finishes_read on early_finishes for select to authenticated
    using (app_is_owner());
end
$mig$;

-- Internal: ends tech p_tech's running service(s) on p_appointment now and records it when it is at least
-- p_min_record minutes early. Returns the minutes saved (0 = nothing was running).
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

  -- The running services end now (never before they began); the booked end is kept for the turn count
  update appointment_items
     set planned_end_at = coalesce(planned_end_at, end_at),
         end_at = greatest(v_now, start_at + interval '1 minute')
   where appointment_id = p_appointment and tech_id = p_tech and active
     and start_at <= v_now and end_at > v_now + interval '1 minute';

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

-- "Tech finished" button. Returns { minutes_early } or null when nothing was running.
create or replace function tech_finished_early(p_appointment uuid, p_tech uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_early integer;
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from appointments where id = p_appointment and status in ('started', 'arrived', 'booked')) then
    return null;
  end if;
  v_early := finish_running_items(p_appointment, p_tech, 'button', 1);
  if v_early < 1 then return null; end if;
  return jsonb_build_object('minutes_early', v_early);
end
$$;
revoke execute on function tech_finished_early(uuid, uuid) from public, anon;
grant  execute on function tech_finished_early(uuid, uuid) to authenticated;

-- Checkout / payment: whoever is still running when the customer is checked out finishes now.
create or replace function appointment_checked_out(p_appointment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from appointments where id = p_appointment and status in ('started', 'arrived', 'booked')) then
    return;
  end if;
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
