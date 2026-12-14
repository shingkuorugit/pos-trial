-- 069: one-tap "verify my email" links. Same table as the 6-digit codes, new purpose 'verifylink'
-- (only a SHA-256 of the link token is stored). Safe to re-run.
do $$
declare c text;
begin
  if to_regclass('public.client_email_tokens') is null then return; end if;
  for c in select conname from pg_constraint where conrelid = 'client_email_tokens'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%purpose%' loop
    execute format('alter table client_email_tokens drop constraint %I', c);
  end loop;
  alter table client_email_tokens add constraint client_email_tokens_purpose_check check (purpose in ('verify', 'change', 'reset', 'verifylink'));
end $$;
