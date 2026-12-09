-- Activity log: flag visits that were cleared (checked out / no-show / cancelled) on a later day than they were booked for.
-- Pairs with the In progress "Previous days" tab: reception clears yesterday's leftovers, the owner sees them flagged.
-- Redefines log_appointment_activity() (the triggers from 024 keep pointing at it). Safe to re-run.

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
    -- A visit cleared (checked out, no-show, cancelled) on a LATER day than it was booked for: it sat uncleared overnight.
    if new.status in ('completed', 'cancelled', 'no_show') and v_start is not null
       and (v_start at time zone 'America/Toronto')::date < (now() at time zone 'America/Toronto')::date then
      v_flag := true;
      v_reason := concat_ws('; ', v_reason, 'Cleared late: the visit was on ' || to_char(v_start at time zone 'America/Toronto', 'Mon DD') || ' but was only closed today');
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

