-- Gift cards issued (sold) to customers
create table if not exists gift_cards (
  id                uuid primary key default gen_random_uuid(),
  code              char(6) not null unique,
  original_amount   numeric(10,2) not null,
  remaining_balance numeric(10,2) not null,
  issued_slip_id    uuid references slips(id) on delete set null,
  created_at        timestamptz not null default now()
);
alter table gift_cards enable row level security;
drop policy if exists "auth_all" on gift_cards;
create policy "auth_all" on gift_cards for all to authenticated using (true) with check (true);

-- Per-slip record of gift cards sold within that transaction
create table if not exists slip_gift_card_sales (
  id      uuid primary key default gen_random_uuid(),
  slip_id uuid not null references slips(id) on delete cascade,
  code    char(6) not null,
  amount  numeric(10,2) not null
);
alter table slip_gift_card_sales enable row level security;
drop policy if exists "auth_all" on slip_gift_card_sales;
create policy "auth_all" on slip_gift_card_sales for all to authenticated using (true) with check (true);

-- Total value of gift cards sold within a slip (not taxed, not discounted)
alter table slips add column if not exists gift_card_sales_total numeric(10,2) not null default 0;
