create table if not exists user_profiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  role    text not null default 'tech' check (role in ('owner', 'manager', 'tech')),
  tech_id uuid references nail_techs(id),
  name    text
);

alter table user_profiles enable row level security;
create policy "auth_all" on user_profiles for all to authenticated using (true) with check (true);
