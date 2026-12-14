-- 073: "Referred by" at checkout. Staff enter the phone number of the client who sent a NEW client; when the new client's first
-- visit is paid, the referrer gets loyalty credits (app_settings.referral_bonus_credits, 0 / blank = program off, default off;
-- needs the loyalty program switched on). One reward per referred client, ever. Undone (credits taken back) if that first visit
-- is voided / undone; the next paid visit then earns it again. Every reward / reversal is written to the Staff Activity log
-- (entity 'client', action 'credits_referral'). Safe to re-run.
alter table clients add column if not exists referred_by_id uuid references clients(id) on delete set null;

create table if not exists referral_rewards (
  id          uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references clients(id) on delete cascade,
  referred_id uuid not null references clients(id) on delete cascade unique,
  slip_id     uuid references slips(id) on delete set null,
  credits     int  not null,
  created_at  timestamptz not null default now()
);
alter table referral_rewards enable row level security;
drop policy if exists "owner read" on referral_rewards;
create policy "owner read" on referral_rewards for select to authenticated using (app_is_owner());

create or replace function referral_bonus() returns int language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select value from app_settings where key = 'loyalty_enabled'), '') <> 'true' then 0
    else greatest(0, coalesce(nullif((select value from app_settings where key = 'referral_bonus_credits'), '')::numeric, 0)::int)
  end
$$;

-- Front desk: record who referred this client. Only for a client with no paid visits yet and no referrer.
create or replace function set_client_referrer(p_client_id uuid, p_referrer_phone text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c record;
  r record;
  v_digits text := right(regexp_replace(coalesce(p_referrer_phone, ''), '\D', '', 'g'), 10);
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if referral_bonus() <= 0 then raise exception 'The referral program is turned off'; end if;
  if length(v_digits) < 10 then raise exception 'Enter the full 10-digit phone number'; end if;
  select id, name, referred_by_id into c from clients where id = p_client_id for update;
  if not found then raise exception 'Client not found'; end if;
  if c.referred_by_id is not null then raise exception 'This client already has a referrer'; end if;
  if exists (select 1 from slips where client_id = c.id and coalesce(is_voided, false) = false) then
    raise exception 'Referrals only count for new clients (this client already has visits)';
  end if;
  select id, name into r from clients
    where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = v_digits and id <> c.id
    order by client_id_number nulls last limit 1;
  if not found then raise exception 'No client found with that phone number'; end if;
  update clients set referred_by_id = r.id where id = c.id;
  return r.name;
end $$;

-- Front desk: after a slip is saved, reward the referrer when it is the referred client's first paid visit.
create or replace function award_referral_for_slip(p_slip_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  s record;
  c record;
  r record;
  a record;
  v_bonus int := referral_bonus();
  v_new int;
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if v_bonus <= 0 then return 0; end if;
  select id, client_id, coalesce(is_voided, false) as voided into s from slips where id = p_slip_id;
  if not found or s.voided or s.client_id is null then return 0; end if;
  select id, name, referred_by_id into c from clients where id = s.client_id;
  if c.referred_by_id is null or c.referred_by_id = c.id then return 0; end if;
  if exists (select 1 from referral_rewards where referred_id = c.id) then return 0; end if;
  if exists (select 1 from slips where client_id = c.id and id <> s.id and coalesce(is_voided, false) = false) then return 0; end if;
  select id, name, coalesce(referral_credits, 0) as credits into r from clients where id = c.referred_by_id for update;
  if not found then return 0; end if;
  insert into referral_rewards (referrer_id, referred_id, slip_id, credits) values (r.id, c.id, s.id, v_bonus);
  v_new := r.credits + v_bonus;
  update clients set referral_credits = v_new where id = r.id;
  if to_regclass('public.activity_log') is not null then
    select * into a from activity_actor();
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name)
    values (a.actor_id, a.actor_name, a.actor_kind, 'client', r.id, 'credits_referral', r.credits::text, v_new::text, left('Referred ' || c.name, 200), r.name);
  end if;
  return v_bonus;
end $$;

-- Front desk: that first visit was voided / undone, so take the reward back (never below 0). A later paid visit can earn it again.
create or replace function revoke_referral_for_slip(p_slip_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  w record;
  r record;
  a record;
  v_new int;
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  select * into w from referral_rewards where slip_id = p_slip_id for update;
  if not found then return 0; end if;
  select id, name, coalesce(referral_credits, 0) as credits into r from clients where id = w.referrer_id for update;
  if found then
    v_new := greatest(0, r.credits - w.credits);
    update clients set referral_credits = v_new where id = r.id;
    if to_regclass('public.activity_log') is not null then
      select * into a from activity_actor();
      insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name)
      values (a.actor_id, a.actor_name, a.actor_kind, 'client', r.id, 'credits_referral', r.credits::text, v_new::text, 'Referral reward taken back (visit voided)', r.name);
    end if;
  end if;
  delete from referral_rewards where id = w.id;
  return w.credits;
end $$;

revoke execute on function set_client_referrer(uuid, text), award_referral_for_slip(uuid), revoke_referral_for_slip(uuid) from public, anon;
grant  execute on function set_client_referrer(uuid, text), award_referral_for_slip(uuid), revoke_referral_for_slip(uuid) to authenticated;
revoke execute on function referral_bonus() from public, anon;
grant  execute on function referral_bonus() to authenticated;
