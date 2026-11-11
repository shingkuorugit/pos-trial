-- ═══════════════════════════════════════════════════════════════════════════
-- 022 — Booking page order (categories + services). Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- Position of a service within its category on the booking page.
alter table service_catalog add column if not exists sort_order integer not null default 0;

-- Category tab order on the booking page: JSON array of category names.
-- Empty = automatic (alphabetical, add-ons/extras last).
insert into app_settings (key, value) values ('booking_category_order', '[]')
on conflict (key) do nothing;
