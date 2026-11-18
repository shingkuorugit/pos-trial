-- ═══════════════════════════════════════════════════════════════════════════
-- 035 — Add-ons & pick-one groups for the booking menu (owner setup; Stage 1)
--
--   service_catalog.is_addon         true = an add-on, shown only attached to a
--                                    main service, never in the main menu.
--   service_catalog.exclusive_group  mains sharing a non-null label block each
--                                    other for the same guest (e.g. 'Hands' =
--                                    Bio Gel / Acrylic / Dip → pick one). Null =
--                                    freely addable alongside others.
--   service_addons                   which add-ons a main offers (many-to-many):
--                                    one add-on (Nail art) can attach to many
--                                    mains. The add-on is done by the main's tech.
--
--   Stage 1 is owner setup only; the /book flow that uses it comes next. Nothing
--   here changes the booking page yet.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

alter table service_catalog add column if not exists is_addon        boolean not null default false;
alter table service_catalog add column if not exists exclusive_group text;

create table if not exists service_addons (
  main_service_id  uuid not null references service_catalog(id) on delete cascade,
  addon_service_id uuid not null references service_catalog(id) on delete cascade,
  sort_order       integer not null default 0,
  primary key (main_service_id, addon_service_id),
  check (main_service_id <> addon_service_id)
);
create index if not exists service_addons_addon_idx on service_addons (addon_service_id);

-- Everyone reads (booking API + staff settings), owner writes.
alter table service_addons enable row level security;
drop policy if exists "read"         on service_addons;
drop policy if exists "owner insert" on service_addons;
drop policy if exists "owner update" on service_addons;
drop policy if exists "owner delete" on service_addons;
create policy "read"         on service_addons for select to authenticated using (true);
create policy "owner insert" on service_addons for insert to authenticated with check (app_is_owner());
create policy "owner update" on service_addons for update to authenticated using (app_is_owner()) with check (app_is_owner());
create policy "owner delete" on service_addons for delete to authenticated using (app_is_owner());
