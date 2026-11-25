-- 040: an add-on category can ALSO be booked on its own.
--
-- service_categories.is_addon = true normally hides a category's services from
-- the /book menu (they only appear under the mains that offer them). With
-- also_main = true they show in both places: as add-ons under offering mains,
-- and in the menu as mains in their own right (needing a qualified tech like
-- any main). Ignored unless is_addon is true. Safe to re-run.

alter table if exists service_categories
  add column if not exists also_main boolean not null default false;
