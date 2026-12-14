-- ═══════════════════════════════════════════════════════════════════════════
-- 074: Gift cards (owner switch app_settings.gift_cards_enabled, OFF by default)
--
-- Numbers are generated ONLY here (random, 7 or 8 digits per app_settings.gift_card_digits, the last digit a Luhn
-- check digit so a mistyped number is rejected before it can hit someone else's card). Balances change ONLY through
-- the functions below: nobody edits gift_cards directly any more. Every sale / use / refund is a row in
-- gift_card_events. Statuses: sold (unused), partial (some used), redeemed (nothing left), refunded, void.
-- Cards from the old system (6 characters) keep working and show as "legacy".
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

-- The old column was char(6); new numbers are longer
alter table gift_cards alter column code type text using trim(code);
alter table slip_gift_card_sales alter column code type text using trim(code);

alter table gift_cards add column if not exists status text;
update gift_cards set status = case
  when remaining_balance <= 0 then 'redeemed'
  when remaining_balance < original_amount then 'partial'
  else 'sold' end
 where status is null;
alter table gift_cards alter column status set default 'sold';
alter table gift_cards alter column status set not null;
alter table gift_cards add column if not exists buyer_name text;
alter table gift_cards add column if not exists buyer_phone text;
alter table gift_cards add column if not exists sold_by_name text;

create table if not exists gift_card_events (
  id         uuid primary key default gen_random_uuid(),
  card_id    uuid not null references gift_cards(id) on delete cascade,
  kind       text not null,            -- sold | redeemed | restored | refunded | void
  amount     numeric(10,2) not null default 0,
  slip_id    uuid references slips(id) on delete set null,
  by_name    text,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists gift_card_events_card_idx on gift_card_events (card_id, created_at);
alter table gift_card_events enable row level security;

-- One counter for wrong numbers typed at the till (5 misses lock lookups for a minute)
create table if not exists gift_card_lock (
  id           int primary key default 1 check (id = 1),
  failed       int not null default 0,
  locked_until timestamptz
);
alter table gift_card_lock enable row level security;
insert into gift_card_lock (id) values (1) on conflict (id) do nothing;

-- Reading: owner + manager only. Writing: nobody directly (the functions below are security definer).
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in ('gift_cards', 'gift_card_events', 'gift_card_lock') loop
    execute format('drop policy if exists %I on %I', p.policyname, p.tablename);
  end loop;
end $$;
create policy "gift cards: manager read"       on gift_cards       for select to authenticated using (app_role() in ('owner', 'manager'));
create policy "gift card events: manager read" on gift_card_events for select to authenticated using (app_role() in ('owner', 'manager'));

-- ── helpers ────────────────────────────────────────────────────────────────
-- Luhn check digit for a numeric body: appending it makes the whole number pass the Luhn test
create or replace function gift_card_check_digit(p_body text) returns int
language plpgsql immutable as $$
declare i int; d int; s int := 0; n int := length(p_body);
begin
  for i in reverse n..1 loop
    d := substr(p_body, i, 1)::int;
    if (n - i) % 2 = 0 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d;
  end loop;
  return (10 - s % 10) % 10;
end $$;

create or replace function gift_card_number_ok(p_code text) returns boolean
language plpgsql immutable as $$
begin
  if p_code !~ '^[0-9]{7,8}$' then return true; end if;   -- not the new format (old 6-character cards): nothing to check
  return gift_card_check_digit(left(p_code, length(p_code) - 1)) = right(p_code, 1)::int;
end $$;

create or replace function gift_card_actor() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from user_profiles where id = auth.uid()), 'Unknown')
$$;

-- ── Sell: creates the card (status sold) and returns its number ────────────
create or replace function gift_card_issue(p_amount numeric, p_buyer_name text, p_buyer_phone text, p_slip uuid, p_sold_by text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_digits int := case when coalesce((select value from app_settings where key = 'gift_card_digits'), '8') = '7' then 7 else 8 end;
  v_body text; v_code text; v_id uuid; v_try int := 0;
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if coalesce((select value from app_settings where key = 'gift_cards_enabled'), 'false') <> 'true' then
    raise exception 'Gift cards are turned off';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000 then raise exception 'Enter a gift card amount between $0.01 and $10,000'; end if;
  -- the same sale never makes two cards for one press (a retry after a network error returns the card already made)
  if p_slip is not null then
    select code into v_code from gift_cards where issued_slip_id = p_slip and status <> 'void' order by created_at limit 1;
    if v_code is not null then return v_code; end if;
  end if;
  loop
    v_try := v_try + 1;
    if v_try > 30 then raise exception 'Could not make a gift card number, try again'; end if;
    v_body := (1 + floor(random() * 9))::int::text;
    while length(v_body) < v_digits - 1 loop v_body := v_body || floor(random() * 10)::int::text; end loop;
    v_code := v_body || gift_card_check_digit(v_body)::text;
    exit when not exists (select 1 from gift_cards where code = v_code);
  end loop;
  insert into gift_cards (code, original_amount, remaining_balance, issued_slip_id, status, buyer_name, buyer_phone, sold_by_name)
  values (v_code, round(p_amount, 2), round(p_amount, 2), p_slip, 'sold', nullif(trim(p_buyer_name), ''), nullif(trim(p_buyer_phone), ''), nullif(trim(p_sold_by), ''))
  returning id into v_id;
  insert into gift_card_events (card_id, kind, amount, slip_id, by_name, note)
  values (v_id, 'sold', round(p_amount, 2), p_slip, coalesce(nullif(trim(p_sold_by), ''), gift_card_actor()), null);
  return v_code;
end $$;

-- ── Look up at the till: balance + status, or why not ──────────────────────
create or replace function gift_card_lookup(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c gift_cards; l gift_card_lock; v_code text := trim(coalesce(p_code, ''));
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  select * into l from gift_card_lock where id = 1 for update;
  if l.locked_until is not null and l.locked_until > now() then
    raise exception 'GIFT_LOCKED: too many wrong numbers, wait a minute';
  end if;
  if v_code <> '' and gift_card_number_ok(v_code) then
    select * into c from gift_cards where code = v_code;
  end if;
  if c.id is null then
    update gift_card_lock set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '1 minute' else null end where id = 1;
    return jsonb_build_object('found', false, 'invalid', v_code ~ '^[0-9]{7,8}$' and not gift_card_number_ok(v_code));
  end if;
  update gift_card_lock set failed = 0, locked_until = null where id = 1;
  return jsonb_build_object('found', true, 'id', c.id, 'code', c.code, 'status', c.status,
    'remaining', c.remaining_balance, 'original', c.original_amount, 'buyer_name', c.buyer_name);
end $$;

-- ── Use part or all of a card on a slip ────────────────────────────────────
create or replace function gift_card_redeem(p_code text, p_amount numeric, p_slip uuid) returns numeric
language plpgsql security definer set search_path = public as $$
declare c gift_cards; v_left numeric;
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  select * into c from gift_cards where code = trim(p_code) for update;
  if c.id is null then raise exception 'Gift card not found'; end if;
  if c.status in ('void', 'refunded', 'redeemed') then raise exception 'This gift card can no longer be used (%)', c.status; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Nothing to take off the card'; end if;
  if round(p_amount, 2) > c.remaining_balance then raise exception 'The gift card only has $% left', c.remaining_balance; end if;
  -- the same slip never takes the same amount twice (retry after a network error)
  if p_slip is not null and exists (select 1 from gift_card_events where card_id = c.id and slip_id = p_slip and kind = 'redeemed') then
    return c.remaining_balance;
  end if;
  v_left := round(c.remaining_balance - p_amount, 2);
  update gift_cards set remaining_balance = v_left, status = case when v_left <= 0 then 'redeemed' else 'partial' end where id = c.id;
  insert into gift_card_events (card_id, kind, amount, slip_id, by_name) values (c.id, 'redeemed', round(p_amount, 2), p_slip, gift_card_actor());
  return v_left;
end $$;

-- ── A sale was undone / voided: give back what it took off cards ───────────
create or replace function gift_card_restore_for_slip(p_slip uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; c gift_cards; v_left numeric;
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  for e in select * from gift_card_events r where r.slip_id = p_slip and r.kind = 'redeemed'
              and not exists (select 1 from gift_card_events x where x.card_id = r.card_id and x.slip_id = p_slip and x.kind = 'restored') loop
    select * into c from gift_cards where id = e.card_id for update;
    if c.status = 'void' or c.status = 'refunded' then continue; end if;
    v_left := round(c.remaining_balance + e.amount, 2);
    update gift_cards set remaining_balance = v_left, status = case when v_left >= original_amount then 'sold' else 'partial' end where id = c.id;
    insert into gift_card_events (card_id, kind, amount, slip_id, by_name, note) values (c.id, 'restored', e.amount, p_slip, gift_card_actor(), 'Sale undone');
  end loop;
end $$;

-- ── A sale that SOLD a card was undone / voided: cancel the card if nothing was used ──
create or replace function gift_card_void_for_slip(p_slip uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c gift_cards;
begin
  if not app_is_front_desk() then raise exception 'Not allowed'; end if;
  for c in select * from gift_cards where issued_slip_id = p_slip for update loop
    if c.status = 'void' then continue; end if;
    if c.status <> 'sold' or c.remaining_balance <> c.original_amount then
      raise exception 'GIFTCARD_USED: the gift card #% from this sale has already been used, so the sale cannot be undone', c.code;
    end if;
    update gift_cards set status = 'void', remaining_balance = 0 where id = c.id;
    insert into gift_card_events (card_id, kind, amount, slip_id, by_name, note) values (c.id, 'void', c.original_amount, p_slip, gift_card_actor(), 'Sale undone');
  end loop;
end $$;

-- ── Owner refunds what is left on a card ───────────────────────────────────
create or replace function gift_card_refund(p_card uuid, p_note text) returns numeric
language plpgsql security definer set search_path = public as $$
declare c gift_cards; v numeric;
begin
  if not app_is_owner() then raise exception 'Owner only'; end if;
  select * into c from gift_cards where id = p_card for update;
  if c.id is null then raise exception 'Gift card not found'; end if;
  if c.status not in ('sold', 'partial') or c.remaining_balance <= 0 then raise exception 'There is nothing left on this card to refund'; end if;
  v := c.remaining_balance;
  update gift_cards set remaining_balance = 0, status = 'refunded' where id = c.id;
  insert into gift_card_events (card_id, kind, amount, by_name, note) values (c.id, 'refunded', v, gift_card_actor(), nullif(trim(p_note), ''));
  return v;
end $$;

revoke execute on function gift_card_issue(numeric, text, text, uuid, text), gift_card_lookup(text), gift_card_redeem(text, numeric, uuid),
  gift_card_restore_for_slip(uuid), gift_card_void_for_slip(uuid), gift_card_refund(uuid, text) from public, anon;
grant  execute on function gift_card_issue(numeric, text, text, uuid, text), gift_card_lookup(text), gift_card_redeem(text, numeric, uuid),
  gift_card_restore_for_slip(uuid), gift_card_void_for_slip(uuid), gift_card_refund(uuid, text) to authenticated;

insert into app_settings (key, value) values ('gift_cards_enabled', 'false') on conflict (key) do nothing;
insert into app_settings (key, value) values ('gift_card_digits', '8') on conflict (key) do nothing;
