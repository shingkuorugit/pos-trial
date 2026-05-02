alter table clients add column if not exists visit_dates text[] not null default array[]::text[];
