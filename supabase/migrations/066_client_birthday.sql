-- 066: client birthday (month and day only, 'MM-DD'; no year on purpose). The client sets it themselves on
-- My Appointments -> Account settings. Shown to staff on the client profile. Safe to re-run.
alter table clients add column if not exists birthday text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'clients_birthday_format') then
    alter table clients add constraint clients_birthday_format check (birthday is null or birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');
  end if;
end $$;
