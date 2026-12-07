-- 052: the owner can add loyalty credits to any client (Loyalty page → "Add credits").
-- Owner only, enforced here in the database: nobody else can call it. Every adjustment is written
-- to the owner's Staff Activity log (entity 'client', action 'credits_adjusted') with the old and
-- new balance and the owner's note. Credits never go below 0. Safe to re-run.
do $$
begin
  if to_regclass('public.activity_log') is not null then
    alter table activity_log drop constraint if exists activity_log_entity_check;
    alter table activity_log add constraint activity_log_entity_check
      check (entity in ('appointment', 'slip', 'shift', 'user', 'export', 'login', 'client'));
  end if;
end $$;

create or replace function adjust_client_credits(p_client_id uuid, p_delta int, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  c record;
  a record;
  v_new int;
begin
  if auth.uid() is null or not app_is_owner() then raise exception 'Only the owner can change loyalty credits'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000 then raise exception 'Enter a number of credits between 1 and 1000'; end if;
  select id, name, coalesce(referral_credits, 0) as credits into c from clients where id = p_client_id for update;
  if not found then raise exception 'Client not found'; end if;
  v_new := greatest(0, c.credits + p_delta);
  update clients set referral_credits = v_new where id = c.id;
  if to_regclass('public.activity_log') is not null then
    select * into a from activity_actor();
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name)
    values (a.actor_id, a.actor_name, a.actor_kind, 'client', c.id, 'credits_adjusted', c.credits::text, v_new::text, left(nullif(btrim(coalesce(p_note, '')), ''), 200), c.name);
  end if;
  return v_new;
end $$;
revoke execute on function adjust_client_credits(uuid, int, text) from public, anon;
grant  execute on function adjust_client_credits(uuid, int, text) to authenticated;
