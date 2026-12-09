-- ═══════════════════════════════════════════════════════════════════════════
-- Turn THIS Supabase project into a TRIAL salon (run once, in the SQL editor).
--   1. Run supabase/setup.sql (or all migrations) first, as for any salon.
--   2. Put this salon's exact current salon_name below and run it.
-- It only switches trial mode on and adds TECH A-D if there are no techs yet; it deletes nothing.
-- Afterwards the owner sees "Trial salon: factory reset" in Admin → Settings → Salon & payments.
-- NEVER run this on a real salon's database: it adds a wipe-everything button for the owner.
-- ═══════════════════════════════════════════════════════════════════════════
select trial_enable('Nail Studio');   -- ← the salon_name currently saved on THIS database
