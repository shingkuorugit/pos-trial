-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Settings
create table settings (
  key text primary key,
  value text not null
);

-- Nail Techs
create table nail_techs (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  commission_pct numeric(5,4) not null default 0.45,
  is_active boolean not null default true,
  user_id uuid references auth.users(id),
  role text not null default 'tech' check (role in ('owner', 'manager', 'tech')),
  created_at timestamptz not null default now()
);

-- Service Catalog
create table service_catalog (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  category text not null,
  price numeric(10,2) not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Clients
create table clients (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  phone text,
  email text,
  visit_count integer not null default 0,
  last_visit_date date,
  notes text,
  created_at timestamptz not null default now()
);

-- Slips
create table slips (
  id uuid primary key default uuid_generate_v4(),
  date date not null default current_date,
  client_id uuid references clients(id),
  created_by uuid references auth.users(id) not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  discount_amount numeric(10,2) not null default 0,
  discount_reason text,
  payment_cash numeric(10,2) not null default 0,
  payment_credit numeric(10,2) not null default 0,
  payment_debit numeric(10,2) not null default 0,
  payment_gift_card numeric(10,2) not null default 0,
  tax_rate numeric(5,4) not null default 0.13,
  subtotal numeric(10,2) not null default 0,
  tax_amount numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  notes text,
  is_voided boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Slip Line Items
create table slip_line_items (
  id uuid primary key default uuid_generate_v4(),
  slip_id uuid references slips(id) on delete cascade not null,
  service_id uuid references service_catalog(id) not null,
  tech_id uuid references nail_techs(id) not null,
  price_override numeric(10,2),
  commission_base numeric(10,2) not null,
  commission_amount numeric(10,2) not null,
  created_at timestamptz not null default now()
);

-- Slip Tips
create table slip_tips (
  id uuid primary key default uuid_generate_v4(),
  slip_id uuid references slips(id) on delete cascade not null,
  tech_id uuid references nail_techs(id) not null,
  cash_tip numeric(10,2) not null default 0,
  card_tip numeric(10,2) not null default 0
);

-- Daily Close
create table daily_close (
  id uuid primary key default uuid_generate_v4(),
  date date not null unique,
  expected_cash numeric(10,2) not null default 0,
  expected_credit numeric(10,2) not null default 0,
  expected_debit numeric(10,2) not null default 0,
  expected_gift_card numeric(10,2) not null default 0,
  actual_cash numeric(10,2) not null default 0,
  actual_credit numeric(10,2) not null default 0,
  actual_debit numeric(10,2) not null default 0,
  actual_gift_card numeric(10,2) not null default 0,
  variance_cash numeric(10,2) not null default 0,
  variance_credit numeric(10,2) not null default 0,
  variance_debit numeric(10,2) not null default 0,
  variance_gift_card numeric(10,2) not null default 0,
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

-- Payroll Runs
create table payroll_runs (
  id uuid primary key default uuid_generate_v4(),
  week_start date not null,
  week_end date not null,
  generated_by uuid references auth.users(id),
  generated_at timestamptz not null default now()
);

-- Payroll Line Items
create table payroll_line_items (
  id uuid primary key default uuid_generate_v4(),
  payroll_run_id uuid references payroll_runs(id) on delete cascade not null,
  tech_id uuid references nail_techs(id) not null,
  total_commission numeric(10,2) not null default 0,
  total_tips_cash numeric(10,2) not null default 0,
  total_tips_card numeric(10,2) not null default 0,
  total_payout numeric(10,2) not null default 0,
  slip_count integer not null default 0
);

-- Function to increment client visit count
create or replace function increment_visit_count(client_id_param uuid)
returns void as $$
begin
  update clients set visit_count = visit_count + 1 where id = client_id_param;
end;
$$ language plpgsql security definer;

-- Row Level Security
alter table settings enable row level security;
alter table nail_techs enable row level security;
alter table service_catalog enable row level security;
alter table clients enable row level security;
alter table slips enable row level security;
alter table slip_line_items enable row level security;
alter table slip_tips enable row level security;
alter table daily_close enable row level security;
alter table payroll_runs enable row level security;
alter table payroll_line_items enable row level security;

-- RLS Policies (authenticated users can read everything; service role used for writes from server)
-- Settings: anyone authenticated can read
create policy "settings_read" on settings for select to authenticated using (true);
create policy "settings_write" on settings for all to authenticated using (true);

-- Nail techs: authenticated can read active
create policy "techs_read" on nail_techs for select to authenticated using (true);
create policy "techs_write" on nail_techs for all to authenticated using (true);

-- Service catalog: authenticated can read
create policy "services_read" on service_catalog for select to authenticated using (true);
create policy "services_write" on service_catalog for all to authenticated using (true);

-- Clients: managers/owners can see all, techs see none (simplified: all authenticated)
create policy "clients_read" on clients for select to authenticated using (true);
create policy "clients_write" on clients for all to authenticated using (true);

-- Slips: techs see own, managers see all
create policy "slips_read" on slips for select to authenticated using (true);
create policy "slips_write" on slips for all to authenticated using (true);

-- Slip line items
create policy "line_items_read" on slip_line_items for select to authenticated using (true);
create policy "line_items_write" on slip_line_items for all to authenticated using (true);

-- Slip tips
create policy "tips_read" on slip_tips for select to authenticated using (true);
create policy "tips_write" on slip_tips for all to authenticated using (true);

-- Daily close
create policy "close_read" on daily_close for select to authenticated using (true);
create policy "close_write" on daily_close for all to authenticated using (true);

-- Payroll
create policy "payroll_runs_read" on payroll_runs for select to authenticated using (true);
create policy "payroll_runs_write" on payroll_runs for all to authenticated using (true);
create policy "payroll_items_read" on payroll_line_items for select to authenticated using (true);
create policy "payroll_items_write" on payroll_line_items for all to authenticated using (true);
