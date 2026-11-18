-- ═══════════════════════════════════════════════════════════════════════════
-- 036 — Categories as objects: add-on categories drive the booking menu
--
--   service_categories              one row per category name, with attributes:
--     is_addon         every service in it is an add-on (hidden from the main
--                      menu, offered under mains)
--     hidden_online    the whole category is kept off /book
--     sort_order       menu order
--   main_category_addons            which add-on categories a MAIN category
--                                   offers (per-category, not per-service)
--   main_category_addon_exclusions  specific add-on services a main category
--                                   leaves out of an offered add-on category
--
--   A service is an add-on iff its category is an add-on category. Replaces the
--   per-service is_addon flag and service_addons links (migration 035), whose
--   data is migrated below. Per-service exclusive_group (conflict groups) stays.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists service_categories (
  id            uuid primary key default gen_random_uuid(),
  name          text unique not null,
  is_addon      boolean not null default false,
  hidden_online boolean not null default false,
  sort_order    integer not null default 0
);

create table if not exists main_category_addons (
  main_category_id  uuid not null references service_categories(id) on delete cascade,
  addon_category_id uuid not null references service_categories(id) on delete cascade,
  primary key (main_category_id, addon_category_id),
  check (main_category_id <> addon_category_id)
);

create table if not exists main_category_addon_exclusions (
  main_category_id uuid not null references service_categories(id) on delete cascade,
  addon_service_id uuid not null references service_catalog(id)    on delete cascade,
  primary key (main_category_id, addon_service_id)
);

-- Everyone reads, owner writes.
do $$
declare t text;
begin
  foreach t in array array['service_categories', 'main_category_addons', 'main_category_addon_exclusions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "read" on %I', t);
    execute format('drop policy if exists "owner insert" on %I', t);
    execute format('drop policy if exists "owner update" on %I', t);
    execute format('drop policy if exists "owner delete" on %I', t);
    execute format('create policy "read" on %I for select to authenticated using (true)', t);
    execute format('create policy "owner insert" on %I for insert to authenticated with check (app_is_owner())', t);
    execute format('create policy "owner update" on %I for update to authenticated using (app_is_owner()) with check (app_is_owner())', t);
    execute format('create policy "owner delete" on %I for delete to authenticated using (app_is_owner())', t);
  end loop;
end $$;

-- ── One-time seed from existing data (runs only before any category exists) ──
do $$
begin
  if not exists (select 1 from service_categories) then
    -- A category per distinct name. Mark it an add-on category if its name reads
    -- like "Add ons", or if every service already in it was flagged is_addon.
    insert into service_categories (name, is_addon, sort_order)
    select c.name,
           (lower(regexp_replace(c.name, '[\s_-]+', '', 'g')) in ('addon', 'addons'))
             or (exists (select 1 from service_catalog s where s.category = c.name)
                 and not exists (select 1 from service_catalog s where s.category = c.name and coalesce(s.is_addon, false) = false)),
           (row_number() over (order by c.name)) * 10
    from (select distinct category as name from service_catalog where coalesce(category, '') <> '') c
    on conflict (name) do nothing;

    -- Carry over per-service add-on links (035) as per-category offerings.
    insert into main_category_addons (main_category_id, addon_category_id)
    select distinct mc.id, ac.id
    from service_addons sa
    join service_catalog ms on ms.id = sa.main_service_id
    join service_catalog ad on ad.id = sa.addon_service_id
    join service_categories mc on mc.name = ms.category
    join service_categories ac on ac.name = ad.category
    where mc.id <> ac.id
    on conflict do nothing;
  end if;
end $$;
