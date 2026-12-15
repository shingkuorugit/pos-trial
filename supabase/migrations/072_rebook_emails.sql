-- 072: automatic rebook emails ("It's been 4 weeks, ready for your next visit?"). One row per email sent, so a client is
-- never emailed twice for the same visit (and not again within the owner's "days after last visit"). Written only by the
-- server; the owner can read the history. Settings live in app_settings: rebook_enabled ('true' = on, default off),
-- rebook_after_days (28), rebook_include_all ('true' = also clients who did not tick promotions, implied consent for
-- 2 years after a visit; default off), rebook_subject, rebook_message, rebook_last_run (salon date of the last run). Safe to re-run.
create table if not exists rebook_sends (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references clients(id) on delete cascade,
  visit_date date not null,                                  -- the visit this email was about
  implied    boolean not null default false,                 -- sent on implied consent (client had not ticked promotions)
  sent_at    timestamptz not null default now(),
  unique (client_id, visit_date)
);
create index if not exists rebook_sends_sent_idx on rebook_sends (sent_at desc);
alter table rebook_sends enable row level security;
drop policy if exists "owner read" on rebook_sends;
create policy "owner read" on rebook_sends for select to authenticated using (app_is_owner());
