-- ═══════════════════════════════════════════════════════════════════════════
-- 037 — Service photos (any service, main or add-on)
--
--   service_catalog.image_url  public URL of the service's photo (nullable).
--     Uploaded via Admin → Services (owner only). Shown directly for the main
--     being previewed on /book; shown on click/hover for an add-on in its list.
--
--   A public Storage bucket "service-images" holds the files, so /book (which
--   has no login) can render them with a plain <img src>. Owner-only
--   insert/update/delete; anyone can read. The bucket/policy block only runs
--   when a `storage` schema exists — every real Supabase project has one, but
--   a bare-Postgres test database (no Storage feature) does not, so this stays
--   safe to run anywhere.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

alter table service_catalog add column if not exists image_url text;

do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public)
    values ('service-images', 'service-images', true)
    on conflict (id) do update set public = true;

    execute 'drop policy if exists "service images read" on storage.objects';
    execute 'drop policy if exists "service images owner insert" on storage.objects';
    execute 'drop policy if exists "service images owner update" on storage.objects';
    execute 'drop policy if exists "service images owner delete" on storage.objects';

    execute $pol$create policy "service images read" on storage.objects
      for select using (bucket_id = 'service-images')$pol$;
    execute $pol$create policy "service images owner insert" on storage.objects
      for insert to authenticated with check (bucket_id = 'service-images' and public.app_is_owner())$pol$;
    execute $pol$create policy "service images owner update" on storage.objects
      for update to authenticated using (bucket_id = 'service-images' and public.app_is_owner())$pol$;
    execute $pol$create policy "service images owner delete" on storage.objects
      for delete to authenticated using (bucket_id = 'service-images' and public.app_is_owner())$pol$;
  end if;
end $$;
