-- "All techs do all services" owner switch (app_settings.all_techs_all_services = 'true').
-- While on, every active tech is linked to every active service in tech_services:
--   * turning it on fills in every missing pair (apply_all_techs_all_services(), owner only)
--   * a tech or service added (or switched back to active) later is linked automatically,
--     whichever way it was added (Nail Techs page, Services page, import, starter menu, CRM import).
-- It only ever ADDS pairs; nothing is removed, and turning the switch off keeps the pairs.
-- Safe to re-run.

insert into app_settings (key, value) values ('all_techs_all_services', 'false')
on conflict (key) do nothing;

create or replace function all_techs_all_services_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'all_techs_all_services'), 'false') = 'true'
$$;

-- Owner turns the switch on: save it and link everyone to everything.
create or replace function apply_all_techs_all_services() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not app_is_owner() then raise exception 'Only the owner can change this'; end if;
  insert into app_settings (key, value) values ('all_techs_all_services', 'true')
  on conflict (key) do update set value = 'true';
  insert into tech_services (tech_id, service_id)
  select t.id, s.id from nail_techs t cross join service_catalog s
  where t.is_active and s.is_active
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function apply_all_techs_all_services() from public, anon;
grant execute on function apply_all_techs_all_services() to authenticated;

create or replace function link_new_tech_all_services() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_active and all_techs_all_services_on() then
    insert into tech_services (tech_id, service_id)
    select new.id, s.id from service_catalog s where s.is_active
    on conflict do nothing;
  end if;
  return new;
end $$;

create or replace function link_new_service_all_techs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_active and all_techs_all_services_on() then
    insert into tech_services (tech_id, service_id)
    select t.id, new.id from nail_techs t where t.is_active
    on conflict do nothing;
  end if;
  return new;
end $$;

drop trigger if exists all_techs_link_tech on nail_techs;
create trigger all_techs_link_tech after insert or update of is_active on nail_techs
  for each row execute function link_new_tech_all_services();

drop trigger if exists all_techs_link_service on service_catalog;
create trigger all_techs_link_service after insert or update of is_active on service_catalog
  for each row execute function link_new_service_all_techs();
