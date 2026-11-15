-- ═══════════════════════════════════════════════════════════════════════════
-- 032 — What signed-in clients can set themselves on "My appointments":
--   • preferred techs (shown first when they book, and to staff)
--   • marketing consent. CASL needs proof of express consent: we keep the
--     current answer, when it was last changed and where (online / staff).
-- Password changes use client_accounts (031); nothing new needed for that.
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

alter table clients add column if not exists preferred_tech_ids     uuid[] not null default '{}';
alter table clients add column if not exists marketing_opt_in       boolean not null default false;
alter table clients add column if not exists marketing_consent_at   timestamptz;
alter table clients add column if not exists marketing_consent_source text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_marketing_consent_source_check') then
    alter table clients add constraint clients_marketing_consent_source_check
      check (marketing_consent_source is null or marketing_consent_source in ('online', 'staff'));
  end if;
end $$;
