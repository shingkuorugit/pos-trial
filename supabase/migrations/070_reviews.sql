-- 070: review requests (Clients -> Reviews). One row per visit (slip) we asked for a Google review, so the owner sees
-- "request sent", "link opened" and can tick "reviewed". Google does not tell us who reviewed, so "reviewed" is a manual tick.
-- Settings live in app_settings: review_google_url, review_message, review_min_days, review_auto ('true' = automatic). Safe to re-run.
create table if not exists review_requests (
  id           uuid primary key default gen_random_uuid(),
  slip_id      uuid not null unique references slips(id) on delete cascade,
  client_id    uuid references clients(id) on delete cascade,
  token        uuid not null unique default gen_random_uuid(),   -- in the emailed link; only redirects to the salon's own review page
  source       text not null default 'manual' check (source in ('manual', 'auto')),
  sent_by_name text,
  sent_at      timestamptz not null default now(),
  opened_at    timestamptz,                                       -- first time the emailed button was opened
  reviewed_at  timestamptz,                                       -- ticked by the owner
  reviewed_by  text
);
create index if not exists review_requests_client_idx on review_requests (client_id, sent_at desc);
alter table review_requests enable row level security;
drop policy if exists "owner read" on review_requests;
create policy "owner read" on review_requests for select to authenticated using (app_is_owner());

create or replace function mark_review_done(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not app_is_owner() then raise exception 'Only the owner can do this'; end if;
  update review_requests set reviewed_at = case when p_done then now() else null end,
    reviewed_by = case when p_done then (select name from user_profiles where id = auth.uid()) else null end
  where id = p_id;
end $$;
revoke execute on function mark_review_done(uuid, boolean) from public, anon;
grant  execute on function mark_review_done(uuid, boolean) to authenticated;
