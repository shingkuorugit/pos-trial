-- 051: "Continue with Google" for client accounts (/book/account).
-- A Google account has no password, so password_hash may now be empty, and the Google user id
-- is stored so the same person always lands in the same account. Owner switch (default OFF):
-- app_settings.google_signin = 'true' (Admin → Settings → Emails). Needs GOOGLE_CLIENT_ID and
-- GOOGLE_CLIENT_SECRET in the salon's Vercel project. Safe to re-run.
do $$
begin
  if to_regclass('public.client_accounts') is not null then
    alter table client_accounts alter column password_hash drop not null;
    alter table client_accounts add column if not exists google_sub text;
    create unique index if not exists client_accounts_google_sub_key on client_accounts (google_sub) where google_sub is not null;
  end if;
end $$;
