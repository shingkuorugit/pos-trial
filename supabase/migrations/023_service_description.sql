-- ═══════════════════════════════════════════════════════════════════════════
-- 023 — Service description for the public booking page. Safe to run more than once.
-- Shown to clients only (booking portal). Staff screens don't use it.
-- ═══════════════════════════════════════════════════════════════════════════
alter table service_catalog add column if not exists description text;
