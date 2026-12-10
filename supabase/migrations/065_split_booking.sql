-- 065 — Split Booking: move one guest of a group booking into a booking of their own,
-- so each guest can check out (and pay) on a separate slip.
-- Front desk only (receptionist / manager / owner), only before checkout
-- (pending / booked / arrived / started). Safe to re-run.
--
-- The guest's services keep their techs, times, prices and ANY tags; they just move to a
-- new appointment (its own booking ID, from the existing insert trigger). The guests left
-- behind are renumbered so their labels stay "Guest 2, Guest 3…". Both bookings get a
-- "split" row in the activity log; the automatic "price" row the total change would write
-- is dropped (it is not a price cut).

create or replace function split_appointment_guest(
  p_appt   uuid,
  p_guest  smallint,
  p_client uuid default null,
  p_name   text default null,
  p_phone  text default null,
  p_email  text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a       appointments%rowtype;
  v_new   uuid;
  v_moved numeric(10,2);
  v_guest text;
  v_name  text;
  v_start timestamptz;
  v_actor record;
begin
  if not app_is_front_desk() then
    raise exception 'Only the front desk can split a booking';
  end if;
  select * into a from appointments where id = p_appt for update;
  if not found then raise exception 'Booking not found'; end if;
  if a.status not in ('pending', 'booked', 'arrived', 'started') then
    raise exception 'This booking can no longer be split';
  end if;
  if p_guest is null or p_guest < 1 then
    raise exception 'Only a guest can be split off, not the person who booked';
  end if;
  if not exists (select 1 from appointment_items where appointment_id = p_appt and guest_index = p_guest) then
    raise exception 'That guest is not on this booking';
  end if;

  select coalesce(sum(price), 0), max(guest_name), min(start_at)
    into v_moved, v_guest, v_start
    from appointment_items where appointment_id = p_appt and guest_index = p_guest;
  v_name := coalesce(nullif(trim(p_name), ''), nullif(trim(v_guest), ''), 'Walk-in');

  insert into appointments (client_id, customer_name, customer_phone, customer_email, status, source, total_price,
                            internal_notes, approved_by, approved_at, seen_by_staff, created_by,
                            arrived_at, service_started_at, service_start_marked)
  values (p_client, v_name, coalesce(nullif(trim(p_phone), ''), ''), nullif(trim(p_email), ''), a.status, a.source, v_moved,
          'Split from ' || a.customer_name || '''s group' || coalesce(' (' || a.booking_code || ')', ''),
          a.approved_by, a.approved_at, true, auth.uid(),
          a.arrived_at, a.service_started_at, a.service_start_marked)
  returning id into v_new;

  update appointment_items
     set appointment_id = v_new, guest_index = 0, guest_name = null
   where appointment_id = p_appt and guest_index = p_guest;

  -- Close the gap: Guest 3 becomes Guest 2, and so on.
  update appointment_items
     set guest_index = guest_index - 1
   where appointment_id = p_appt and guest_index > p_guest;

  update appointments set total_price = greatest(coalesce(total_price, 0) - v_moved, 0) where id = p_appt;

  -- The total going down is a split, not a price cut: drop the automatic price row (same transaction).
  delete from activity_log where entity = 'appointment' and entity_id = p_appt and action = 'price' and at = now();

  select * into v_actor from activity_actor();
  insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, detail, customer_name, ref_time, amount)
  values (v_actor.actor_id, v_actor.actor_name, v_actor.actor_kind, 'appointment', p_appt, 'split',
          v_name || ' moved to their own booking', a.customer_name, v_start, v_moved),
         (v_actor.actor_id, v_actor.actor_name, v_actor.actor_kind, 'appointment', v_new, 'split',
          'Split from ' || a.customer_name || '''s group' || coalesce(' (' || a.booking_code || ')', ''), v_name, v_start, v_moved);

  return v_new;
end $$;

revoke all on function split_appointment_guest(uuid, smallint, uuid, text, text, text) from public, anon;
grant execute on function split_appointment_guest(uuid, smallint, uuid, text, text, text) to authenticated;
