-- ═══════════════════════════════════════════════════════════════════════════
-- 025 — Log single-day shift changes in the staff activity log (needs 024).
-- Techs can now change their own days on "My schedule"; the owner sees every
-- change (who, which day, old → new hours) on the Activity page.
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

alter table activity_log drop constraint if exists activity_log_entity_check;
alter table activity_log add constraint activity_log_entity_check
  check (entity in ('appointment', 'slip', 'shift'));

-- "8:00am–7:00pm, 8:00pm–9:00pm" / "Off"
create or replace function shift_summary(shifts jsonb) returns text
language sql immutable as $$
  select coalesce(
    (select string_agg(
              ltrim(to_char(('2000-01-01 ' || (s->>'start'))::timestamp, 'HH12:MIam'), '0') || '–' ||
              ltrim(to_char(('2000-01-01 ' || (s->>'end'))::timestamp,   'HH12:MIam'), '0'),
              ', ' order by s->>'start')
       from jsonb_array_elements(coalesce(shifts, '[]'::jsonb)) s),
    'Off')
$$;

create or replace function log_shift_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a      record;
  v_tech uuid;
  v_date date;
  v_name text;
begin
  select * into a from activity_actor();
  v_tech := case when tg_op = 'DELETE' then old.tech_id else new.tech_id end;
  v_date := case when tg_op = 'DELETE' then old.date else new.date end;
  select name into v_name from nail_techs where id = v_tech;

  if tg_op = 'UPDATE' and new.shifts is not distinct from old.shifts then
    return new;
  end if;

  insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name, ref_time)
  values (
    a.actor_id, a.actor_name, a.actor_kind, 'shift', v_tech,
    case when tg_op = 'DELETE' then 'shift_reset' else 'shift_changed' end,
    case when tg_op = 'INSERT' then 'Regular hours' else shift_summary(old.shifts) end,
    case when tg_op = 'DELETE' then 'Regular hours' else shift_summary(new.shifts) end,
    to_char(v_date, 'Dy Mon FMDD'),
    v_name,
    (v_date + time '12:00') at time zone 'America/Toronto'
  );
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists tech_shift_overrides_activity on tech_shift_overrides;
create trigger tech_shift_overrides_activity after insert or update or delete on tech_shift_overrides
  for each row execute function log_shift_activity();
