-- Allow deleting auth users from the Supabase dashboard without a foreign key error.
-- user_profiles rows will be automatically removed when their auth user is deleted.
-- (On a brand-new database user_profiles doesn't exist yet; 013 creates it with the cascade.)
do $$
begin
  if to_regclass('public.user_profiles') is not null then
    alter table user_profiles drop constraint if exists user_profiles_id_fkey;
    alter table user_profiles
      add constraint user_profiles_id_fkey
      foreign key (id) references auth.users(id) on delete cascade;
  end if;
end $$;
