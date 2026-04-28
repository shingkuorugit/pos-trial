-- Allow deleting auth users from the Supabase dashboard without a foreign key error.
-- user_profiles rows will be automatically removed when their auth user is deleted.
ALTER TABLE user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_id_fkey;

ALTER TABLE user_profiles
  ADD CONSTRAINT user_profiles_id_fkey
  FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
