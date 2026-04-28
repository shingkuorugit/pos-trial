-- Tracks edits made to existing slips so the owner can review changes
create table slip_edit_log (
  id              uuid primary key default gen_random_uuid(),
  slip_id         uuid not null references slips(id) on delete cascade,
  slip_date       date not null,
  client_name     text,
  changed_by      uuid references auth.users(id) on delete set null,
  changed_by_name text,
  changed_at      timestamptz not null default now()
);

alter table slip_edit_log enable row level security;
create policy "Auth users can insert edit log" on slip_edit_log for insert to authenticated with check (true);
create policy "Auth users can read edit log"   on slip_edit_log for select to authenticated using (true);
