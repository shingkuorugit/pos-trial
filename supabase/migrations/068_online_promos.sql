-- 068: Online promos. The owner builds a promo inside Clients -> Email clients; every recipient gets a personal,
-- single-use link (/book?promo=<token>) that only works through online booking, for THAT client. Safe to re-run.
--   online_promos: the offer (% or $ off, which service categories, stack with loyalty?, redeemable at the front desk?)
--   promo_codes:   one row per emailed client (only a SHA-256 of the token is stored); reserved by a booking, used when the slip is saved
-- RLS on; only the owner may read. The public booking API and the email server use the service role.

create table if not exists online_promos (
  id                 uuid primary key default gen_random_uuid(),
  campaign_id        uuid references email_campaigns(id) on delete set null,
  name               text not null,
  discount_type      text not null check (discount_type in ('percent', 'amount')),
  discount_value     numeric(10,2) not null check (discount_value > 0),
  categories         text[] not null default '{}',          -- service category names; empty = every service
  allow_loyalty_stack boolean not null default false,       -- may loyalty credits be spent on the same visit?
  allow_front_desk   boolean not null default false,        -- may staff redeem it at checkout without an online booking?
  valid_days         integer not null default 14 check (valid_days between 1 and 365),
  created_at         timestamptz not null default now()
);
alter table online_promos enable row level security;
drop policy if exists "owner read" on online_promos;
create policy "owner read" on online_promos for select to authenticated using (app_is_owner());

create table if not exists promo_codes (
  id               uuid primary key default gen_random_uuid(),
  promo_id         uuid not null references online_promos(id) on delete cascade,
  client_id        uuid not null references clients(id) on delete cascade,
  token_hash       text not null unique,
  expires_at       timestamptz not null,
  appointment_id   uuid references appointments(id) on delete set null,   -- reserved by this online booking
  redeemed_at      timestamptz,
  redeemed_slip_id uuid,
  created_at       timestamptz not null default now(),
  unique (promo_id, client_id)
);
create index if not exists promo_codes_client_idx on promo_codes (client_id);
alter table promo_codes enable row level security;
drop policy if exists "owner read" on promo_codes;
create policy "owner read" on promo_codes for select to authenticated using (app_is_owner());

-- What the booking got, copied onto the appointment so every staff screen can read it without touching the tables above.
alter table appointments add column if not exists promo_code_id uuid;
alter table appointments add column if not exists promo_name text;
alter table appointments add column if not exists promo_discount numeric(10,2) not null default 0;
alter table appointments add column if not exists promo_loyalty_stack boolean not null default false;

-- Front desk: the unused promos a client has that staff may redeem without an online booking.
create or replace function front_desk_promos(p_client_id uuid)
returns table (code_id uuid, name text, discount_type text, discount_value numeric, categories text[], allow_loyalty_stack boolean)
language sql security definer set search_path = public stable as $$
  select c.id, p.name, p.discount_type, p.discount_value, p.categories, p.allow_loyalty_stack
  from promo_codes c join online_promos p on p.id = c.promo_id
  where app_is_front_desk() and c.client_id = p_client_id and p.allow_front_desk
    and c.redeemed_at is null and c.expires_at > now()
    and (c.appointment_id is null or exists (select 1 from appointments a where a.id = c.appointment_id and a.status in ('cancelled', 'no_show')))
$$;
revoke execute on function front_desk_promos(uuid) from public, anon;
grant  execute on function front_desk_promos(uuid) to authenticated;

-- Mark a promo used when the slip is saved: either the code reserved by an appointment, or a front-desk code picked at checkout.
create or replace function redeem_promo(p_slip_id uuid, p_appointment_id uuid default null, p_code_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not app_is_front_desk() then raise exception 'Not allowed'; end if;
  if p_appointment_id is not null then
    update promo_codes set redeemed_at = now(), redeemed_slip_id = p_slip_id
      where appointment_id = p_appointment_id and redeemed_at is null returning id into v_id;
  elsif p_code_id is not null then
    update promo_codes c set redeemed_at = now(), redeemed_slip_id = p_slip_id
      from online_promos p where c.id = p_code_id and p.id = c.promo_id and p.allow_front_desk
      and c.redeemed_at is null and c.expires_at > now()
      and (c.appointment_id is null or exists (select 1 from appointments a where a.id = c.appointment_id and a.status in ('cancelled', 'no_show')))
      returning c.id into v_id;
  end if;
  return v_id is not null;
end $$;
revoke execute on function redeem_promo(uuid, uuid, uuid) from public, anon;
grant  execute on function redeem_promo(uuid, uuid, uuid) to authenticated;
