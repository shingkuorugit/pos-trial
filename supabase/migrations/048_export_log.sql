-- 048: every data export (client list, payroll, daily close, reports) is written to the
-- owner's Staff Activity log. Called by the app right after the owner re-enters their password.
-- Only a short label is stored (what was exported), never the data. Safe to re-run.
do $$
begin
  if to_regclass('public.activity_log') is not null then
    alter table activity_log drop constraint if exists activity_log_entity_check;
    alter table activity_log add constraint activity_log_entity_check
      check (entity in ('appointment', 'slip', 'shift', 'user', 'export'));
  end if;
end $$;

create or replace function log_export(p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if auth.uid() is null or app_role() is null or to_regclass('public.activity_log') is null then return; end if;
  select * into a from activity_actor();
  insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, detail)
  values (a.actor_id, a.actor_name, a.actor_kind, 'export', gen_random_uuid(), 'exported', left(coalesce(p_what, ''), 120));
end $$;
revoke execute on function log_export(text) from public, anon;
grant  execute on function log_export(text) to authenticated;
