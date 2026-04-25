create table if not exists discount_presets (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  mode       text not null default 'percent',  -- 'percent' or 'fixed'
  value      numeric(10,2) not null default 0,
  sort_order int not null default 0,
  created_at timestamptz default now()
);

alter table discount_presets enable row level security;
create policy "presets_read"  on discount_presets for select to authenticated using (true);
create policy "presets_write" on discount_presets for all    to authenticated using (true);
