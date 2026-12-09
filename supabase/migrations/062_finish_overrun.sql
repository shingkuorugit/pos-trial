-- 062: the Finish button also works when the service is already past its booked end (core 1.35.1).
-- Before, "Finish" only did something while time was left; a service that ran over had nothing to shorten, so it showed
-- no button / "nothing was running". Now it still records the finish time (service_ended_at, marked) and returns
-- { minutes_early: 0 }. Replaces the 059 function. Safe to re-run.
create or replace function tech_finished_early(p_appointment uuid, p_tech uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_early integer; v_now timestamptz := date_trunc('minute', now());
begin
  if not app_is_front_desk() or app_role() = 'inactive' then raise exception 'Not allowed'; end if;
  if not exists (select 1 from appointments where id = p_appointment and status in ('started', 'arrived', 'booked')) then
    return null;
  end if;
  v_early := finish_running_items(p_appointment, p_tech, 'button', 1);
  if v_early >= 1 then
    return jsonb_build_object('minutes_early', v_early);
  end if;
  -- Nothing left to free (already past the booked end): just record that the tech is done
  if exists (select 1 from appointment_items where appointment_id = p_appointment and tech_id = p_tech and active and start_at <= v_now) then
    update appointments set service_ended_at = greatest(coalesce(service_ended_at, v_now), v_now), service_end_marked = true
     where id = p_appointment;
    return jsonb_build_object('minutes_early', 0);
  end if;
  return null;
end
$$;
revoke execute on function tech_finished_early(uuid, uuid) from public, anon;
grant  execute on function tech_finished_early(uuid, uuid) to authenticated;
