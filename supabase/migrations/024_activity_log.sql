-- ═══════════════════════════════════════════════════════════════════════════
-- 024 — Staff activity log (owner-only) + quick prices for custom-price services.
-- Safe to run more than once.
--
-- The log is written ONLY by database triggers, so every change is recorded no
-- matter which screen (or tool) made it. Nobody can edit or delete log rows
-- through the app: there are no insert/update/delete policies, only an
-- owner-only read policy.
--
-- Flags (for the owner to review):
--  • appointment cancelled / marked no-show by staff after it started or after the client arrived
--  • appointment deleted by staff (instead of cancelled)
--  • appointment price lowered after it started
--  • slip voided or deleted, cash amount or total lowered after saving
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Quick prices (one-tap amounts for $0 / custom-price services) ──
alter table service_catalog add column if not exists quick_prices numeric[] not null default '{}';

-- ── Log table ──
create table if not exists activity_log (
  id            bigserial primary key,
  at            timestamptz not null default now(),
  actor_id      uuid,
  actor_name    text,
  actor_kind    text not null default 'staff' check (actor_kind in ('staff', 'client', 'system')),
  entity        text not null check (entity in ('appointment', 'slip')),
  entity_id     uuid not null,
  action        text not null,   -- created | status | price | edited | rescheduled | deleted | voided | payment | total
  from_value    text,
  to_value      text,
  detail        text,
  customer_name text,
  ref_time      timestamptz,     -- appointment start, or slip date (noon)
  amount        numeric(10,2),
  flagged       boolean not null default false,
  flag_reason   text
);
create index if not exists activity_log_at     on activity_log (at desc);
create index if not exists activity_log_entity on activity_log (entity, entity_id);
create index if not exists activity_log_flag   on activity_log (at desc) where flagged;

alter table activity_log enable row level security;
drop policy if exists "owner reads activity" on activity_log;
create policy "owner reads activity" on activity_log for select to authenticated
  using (exists (select 1 from user_profiles p where p.id = auth.uid() and p.role = 'owner'));

-- ── Who is making this change? ──
create or replace function activity_actor(out actor_id uuid, out actor_name text, out actor_kind text)
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_role text;
begin
  actor_id := auth.uid();
  if actor_id is not null then
    actor_kind := 'staff';
    select coalesce(nullif(p.name, ''), u.email) into actor_name
      from auth.users u left join user_profiles p on p.id = u.id
     where u.id = actor_id;
    return;
  end if;
  begin
    v_role := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
                       current_setting('request.jwt.claim.role', true));
  exception when others then v_role := null;
  end;
  if v_role = 'service_role' then
    actor_kind := 'client'; actor_name := 'Client (online booking)';
  else
    actor_kind := 'system'; actor_name := 'System';
  end if;
end $$;

-- ── Appointments ──
create or replace function log_appointment_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a        record;
  v_id     uuid;
  v_start  timestamptz;
  v_staff  boolean;
  v_flag   boolean;
  v_reason text;
begin
  select * into a from activity_actor();
  v_staff := a.actor_kind = 'staff';
  v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  select min(start_at) into v_start from appointment_items where appointment_id = v_id;

  if tg_op = 'INSERT' then
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, to_value, detail, customer_name, amount)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', new.id, 'created', new.status, new.source, new.customer_name, new.total_price);
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- An appointment that never got its services saved (e.g. a double-booking
    -- warning, then "Book anyway") is just a failed save — drop it silently.
    if v_start is null and old.created_at > now() - interval '10 minutes' then
      delete from activity_log where entity = 'appointment' and entity_id = old.id;
      return old;
    end if;
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, customer_name, ref_time, amount, flagged, flag_reason)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', old.id, 'deleted', old.status, old.customer_name, v_start, old.total_price,
            v_staff, case when v_staff then 'Appointment deleted instead of cancelled' end);
    return old;
  end if;

  -- UPDATE: status
  if new.status is distinct from old.status then
    v_flag := false; v_reason := null;
    if v_staff and new.status in ('cancelled', 'no_show') and old.status in ('arrived', 'started') then
      v_flag := true; v_reason := 'Cancelled / no-show after the client had arrived';
    elsif v_staff and new.status = 'cancelled' and v_start is not null and v_start <= now() then
      v_flag := true; v_reason := 'Cancelled after the appointment start time';
    elsif v_staff and new.status = 'no_show' then
      v_flag := true; v_reason := 'Marked no-show — check the client really did not come';
    elsif new.status = 'completed' and new.slip_id is null then
      v_flag := true; v_reason := 'Marked completed without a slip';
    end if;
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name, ref_time, amount, flagged, flag_reason)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', new.id, 'status', old.status, new.status, new.cancel_reason,
            new.customer_name, v_start, new.total_price, v_flag, v_reason);
  end if;

  -- UPDATE: price
  if new.total_price is distinct from old.total_price then
    v_flag := v_staff and coalesce(new.total_price, 0) < coalesce(old.total_price, 0)
              and v_start is not null and v_start <= now();
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, customer_name, ref_time, amount, flagged, flag_reason)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', new.id, 'price', old.total_price::text, new.total_price::text,
            new.customer_name, v_start, new.total_price, v_flag, case when v_flag then 'Price lowered after the appointment started' end);
  end if;

  -- UPDATE: client details / notes
  if (new.client_id, new.customer_name, new.customer_phone, new.customer_email, new.customer_notes, new.internal_notes)
     is distinct from
     (old.client_id, old.customer_name, old.customer_phone, old.customer_email, old.customer_notes, old.internal_notes) then
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, detail, customer_name, ref_time, amount)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', new.id, 'edited',
            case when new.customer_name is distinct from old.customer_name then 'Client: ' || coalesce(old.customer_name, '—') || ' → ' || coalesce(new.customer_name, '—')
                 else 'Client details or notes changed' end,
            new.customer_name, v_start, new.total_price);
  end if;
  return new;
end $$;

drop trigger if exists appointments_activity on appointments;
create trigger appointments_activity after insert or update on appointments
  for each row execute function log_appointment_activity();
drop trigger if exists appointments_activity_delete on appointments;
create trigger appointments_activity_delete before delete on appointments
  for each row execute function log_appointment_activity();

-- ── Appointment services re-saved (moved, re-timed, tech changed, services edited) ──
create or replace function log_appointment_items_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a   record;
  rec record;
  v_from text;
begin
  select * into a from activity_actor();
  for rec in
    select n.appointment_id, ap.customer_name, ap.total_price, ap.created_at, min(n.start_at) as start_at,
           string_agg(coalesce(t.name, '?') || ' ' || to_char(n.start_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MIam')
                      || ' ' || n.service_name, ', ' order by n.start_at) as summary
      from new_items n
      join appointments ap on ap.id = n.appointment_id
      left join nail_techs t on t.id = n.tech_id
     group by n.appointment_id, ap.customer_name, ap.total_price, ap.created_at
  loop
    continue when rec.created_at > now() - interval '10 seconds';   -- first save of a new appointment
    select string_agg(coalesce(t.name, '?') || ' ' || to_char(i.start_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MIam')
                      || ' ' || i.service_name, ', ' order by i.start_at)
      into v_from
      from appointment_items i left join nail_techs t on t.id = i.tech_id
     where i.appointment_id = rec.appointment_id and not i.active;
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, customer_name, ref_time, amount)
    values (a.actor_id, a.actor_name, a.actor_kind, 'appointment', rec.appointment_id, 'rescheduled', v_from, rec.summary,
            rec.customer_name, rec.start_at, rec.total_price);
  end loop;
  return null;
end $$;

drop trigger if exists appointment_items_activity on appointment_items;
create trigger appointment_items_activity after insert on appointment_items
  referencing new table as new_items
  for each statement execute function log_appointment_items_activity();

-- ── Slips (where the money is) ──
create or replace function log_slip_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a     record;
  v_ref timestamptz;
begin
  select * into a from activity_actor();
  if tg_op = 'DELETE' then
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, detail, customer_name, ref_time, amount, flagged, flag_reason)
    values (a.actor_id, a.actor_name, a.actor_kind, 'slip', old.id, 'deleted',
            case when old.payment_cash > 0 then 'Cash $' || old.payment_cash end,
            old.client_name, (old.date + time '12:00') at time zone 'America/Toronto', old.total, true, 'Slip deleted');
    return old;
  end if;

  v_ref := (new.date + time '12:00') at time zone 'America/Toronto';
  if new.is_voided and not coalesce(old.is_voided, false) then
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, detail, customer_name, ref_time, amount, flagged, flag_reason)
    values (a.actor_id, a.actor_name, a.actor_kind, 'slip', new.id, 'voided', new.void_reason, new.client_name, v_ref, old.total, true,
            case when old.payment_cash > 0 then 'Voided a slip paid in cash ($' || old.payment_cash || ')' else 'Slip voided' end);
  elsif not new.is_voided then
    if coalesce(new.payment_cash, 0) < coalesce(old.payment_cash, 0) then
      insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, customer_name, ref_time, amount, flagged, flag_reason)
      values (a.actor_id, a.actor_name, a.actor_kind, 'slip', new.id, 'payment', old.payment_cash::text, new.payment_cash::text,
              new.client_name, v_ref, new.total, true, 'Cash amount lowered after the slip was saved');
    end if;
    if coalesce(new.total, 0) < coalesce(old.total, 0) then
      insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, customer_name, ref_time, amount, flagged, flag_reason)
      values (a.actor_id, a.actor_name, a.actor_kind, 'slip', new.id, 'total', old.total::text, new.total::text,
              new.client_name, v_ref, new.total, true, 'Slip total lowered after it was saved');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists slips_activity on slips;
create trigger slips_activity after update on slips
  for each row execute function log_slip_activity();
drop trigger if exists slips_activity_delete on slips;
create trigger slips_activity_delete before delete on slips
  for each row execute function log_slip_activity();
