-- ═══════════════════════════════════════════════════════════════════════════
-- 039 — Client confirmation emails toggle
--
--   app_settings.client_emails_disabled  'true' (default) | 'false'
--
--   Safe-by-default: client-facing confirmation / cancellation / reschedule
--   emails are OFF until the owner explicitly turns them on in
--   Admin -> Settings. Staff notification emails (migration 038) are
--   unaffected either way, so the owner can verify Resend is wired up
--   correctly before any client ever receives an email.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('client_emails_disabled', 'true')
on conflict (key) do nothing;
