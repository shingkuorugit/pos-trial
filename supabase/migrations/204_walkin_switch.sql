-- ═══════════════════════════════════════════════════════════════════════════
-- 204 — On/off switch for the walk-in (big-button) checkout
--
--   app_settings.walkin_enabled: 'true' = the Checkout menu, /checkout, In progress,
--   Book a time, the checkout codes/PINs and the Calendar → Checkout hand-off are
--   available; anything else (or the key missing) = the app behaves exactly like
--   the booking core. Owner switch: Admin → Settings → Salon & payments.
--   Default OFF. A salon that already uses the walk-in checkout turns it on once.
-- Safe to re-run (never changes an existing value).
-- ═══════════════════════════════════════════════════════════════════════════

insert into app_settings (key, value) values ('walkin_enabled', 'false')
on conflict (key) do nothing;
