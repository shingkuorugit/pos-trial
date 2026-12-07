-- 055: which of these clients are on their FIRST visit? (the "New client" tag on the calendar)
-- A client is new until a visit has been checked out: no completed appointment and no
-- (non-voided) slip. Cancelled and no-show bookings don't count as a visit.
-- Runs as the database owner so techs can see the tag too, even though they can only open their
-- own appointments and slips; it returns just the ids, nothing else. Safe to re-run.
create or replace function clients_first_visit(p_ids uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id
    from clients c
   where auth.uid() is not null
     and app_role() <> 'inactive'
     and c.id = any(p_ids)
     and not exists (select 1 from appointments a where a.client_id = c.id and a.status = 'completed')
     and not exists (select 1 from slips s where s.client_id = c.id and coalesce(s.is_voided, false) = false)
$$;
revoke execute on function clients_first_visit(uuid[]) from public, anon;
grant  execute on function clients_first_visit(uuid[]) to authenticated;
