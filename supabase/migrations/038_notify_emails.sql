-- ═══════════════════════════════════════════════════════════════════════════
-- 038 — Staff notification emails
--
--   app_settings.notify_emails  JSON array of addresses (Admin → Settings)
--                              that get a copy whenever a booking is made,
--                              changed, cancelled, or a change is requested.
--                              Parsed by utils/notifyEmails.mjs, shared by the
--                              client and api/_lib/booking.mjs.
--
--   Sending itself needs RESEND_API_KEY and EMAIL_FROM_ADDRESS set in this
--   salon's Vercel project (see NEW_SALON.md) — with neither set, the booking
--   API just skips sending, so this feature is inert until configured.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('notify_emails', '[]')
on conflict (key) do nothing;
