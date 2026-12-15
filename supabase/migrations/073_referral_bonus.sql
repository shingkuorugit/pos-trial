-- 073: "Referred by" (at checkout, or a new client online). The referring client gets loyalty credits (app_settings.referral_bonus_credits,
-- 0 / blank = program off, default off; needs the loyalty program on) once the NEW client (a) has a PAID visit and (b) is ready:
-- first + last name, phone, and an email they have VERIFIED (client_accounts.email_verified_at). Whichever comes second triggers the
-- payout (a trigger on client_accounts covers every way of verifying). One reward per referred client, ever. Taken back (and payable
-- again later) if the visit it was paid for is voided / undone. Every payout / reversal is in the Staff Activity log (entity 'client',
-- action 'credits_referral'). Safe to re-run.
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
  if exists (select 1 from appointments where client_id = c.id and status = 'completed') then
    raise exception 'Referrals only count for new clients (this client already has visits)';
  end if;
  select id, name into r from clients
    where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) = v_digits and id <> c.id
    order by client_id_number nulls last limit 1;
  if not found then raise exception 'No client found with that phone number'; end if;
  update clients set referred_by_id = r.id where id = c.id;
  return r.name;
end $$;

-- Front desk: a visit booked ONLINE by client A for a guest was handed over to the guest G (new client). A counts as G's referrer, with the
-- same safeguards: G has no paid or completed visit and no referrer yet, A is another person (different phone and email) and has a
-- paid visit. Returns true when recorded. The credits are still paid only after G's paid visit + verified email (referral_release).
create or replace function set_referrer_from_booking(p_new_client uuid, p_booker uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  n record;
  b record;
  v_np text;
  v_bp text;
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if referral_bonus() <= 0 or p_new_client is null or p_booker is null or p_new_client = p_booker then return false; end if;
  select id, phone, email, referred_by_id into n from clients where id = p_new_client for update;
  select id, phone, email into b from clients where id = p_booker;
  if n.id is null or b.id is null or n.referred_by_id is not null then return false; end if;
  if exists (select 1 from slips where client_id = n.id and coalesce(is_voided, false) = false) then return false; end if;
  if exists (select 1 from appointments where client_id = n.id and status = 'completed') then return false; end if;
  v_np := right(regexp_replace(coalesce(n.phone, ''), '\D', '', 'g'), 10);
  v_bp := right(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g'), 10);
  if length(v_np) = 10 and v_np = v_bp then return false; end if;
  if nullif(btrim(coalesce(n.email, '')), '') is not null and lower(btrim(n.email)) = lower(btrim(coalesce(b.email, ''))) then return false; end if;
  if not exists (select 1 from slips where client_id = b.id and coalesce(is_voided, false) = false) then return false; end if;
  update clients set referred_by_id = b.id where id = n.id;
  return true;
end $$;

-- A referred client is READY for the reward only with a first + last name, a phone number and an email the client has verified
-- (client_accounts.email_verified_at, same address as on the client record).
create or replace function referral_client_ready(p_client_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from clients c
      join client_accounts a on a.client_id = c.id
     where c.id = p_client_id
       and array_length(regexp_split_to_array(btrim(coalesce(c.name, '')), '\s+'), 1) >= 2
       and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 10
       and nullif(btrim(coalesce(c.email, '')), '') is not null
       and a.email_verified_at is not null
       and lower(a.email) = lower(btrim(c.email))
  )
$$;

-- Pays the referrer once BOTH have happened: the referred client has a paid (non-voided) visit AND is ready (see above). Whichever comes
-- second triggers it. One reward per referred client, ever. Internal: called by the two entry points below and the verification trigger.
create or replace function referral_release(p_client_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  c record;
  r record;
  a record;
  v_bonus int := referral_bonus();
  v_slip uuid;
  v_new int;
  v_rows int;
begin
  if v_bonus <= 0 then return 0; end if;
  select id, name, referred_by_id into c from clients where id = p_client_id;
  if not found or c.referred_by_id is null or c.referred_by_id = c.id then return 0; end if;
  if exists (select 1 from referral_rewards where referred_id = c.id) then return 0; end if;
  if not referral_client_ready(c.id) then return 0; end if;
  select id into v_slip from slips where client_id = c.id and coalesce(is_voided, false) = false order by date, id limit 1;
  if v_slip is null then return 0; end if;
  select id, name, coalesce(referral_credits, 0) as credits into r from clients where id = c.referred_by_id for update;
  if not found then return 0; end if;
  insert into referral_rewards (referrer_id, referred_id, slip_id, credits) values (r.id, c.id, v_slip, v_bonus) on conflict (referred_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return 0; end if;
  v_new := r.credits + v_bonus;
  update clients set referral_credits = v_new where id = r.id;
  if to_regclass('public.activity_log') is not null then
    select * into a from activity_actor();
    insert into activity_log (actor_id, actor_name, actor_kind, entity, entity_id, action, from_value, to_value, detail, customer_name)
    values (a.actor_id, a.actor_name, a.actor_kind, 'client', r.id, 'credits_referral', r.credits::text, v_new::text, left('Referred ' || c.name, 200), r.name);
  end if;
  return v_bonus;
end $$;

-- Front desk: after a slip is saved, see whether its client's referral is now due (best effort, 0 = nothing due yet).
create or replace function award_referral_for_slip(p_slip_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid;
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  select client_id into v_client from slips where id = p_slip_id and coalesce(is_voided, false) = false;
  if v_client is null then return 0; end if;
  return referral_release(v_client);
end $$;

-- The moment an online account's email becomes verified (any route: code, link, Google, invite), release a waiting referral.
create or replace function client_accounts_referral_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_verified_at is not null then perform referral_release(new.client_id); end if;
  return new;
end $$;
do $$
begin
  if to_regclass('public.client_accounts') is not null then
    drop trigger if exists client_accounts_referral on client_accounts;
    create trigger client_accounts_referral after insert or update of email_verified_at, email on client_accounts
      for each row execute function client_accounts_referral_trg();
  end if;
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

revoke execute on function referral_release(uuid), referral_client_ready(uuid), client_accounts_referral_trg() from public, anon, authenticated;
revoke execute on function set_client_referrer(uuid, text), set_referrer_from_booking(uuid, uuid), award_referral_for_slip(uuid), revoke_referral_for_slip(uuid) from public, anon;
grant  execute on function set_client_referrer(uuid, text), set_referrer_from_booking(uuid, uuid), award_referral_for_slip(uuid), revoke_referral_for_slip(uuid) to authenticated;
revoke execute on function referral_bonus() from public, anon;
grant  execute on function referral_bonus() to authenticated;
