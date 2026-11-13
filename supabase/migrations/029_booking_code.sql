-- ═══════════════════════════════════════════════════════════════════════════
-- 029 — Booking ID: a short code (8 characters, e.g. K7QM4XPA) on every
-- appointment. Shown to the client after booking and on the staff calendar;
-- the client can use it on /book/manage instead of phone + last name.
-- Letters/digits that look alike (0 O 1 I L) are left out.
-- Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function gen_booking_code() returns text
language plpgsql volatile
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 characters
  b bytea;
  code text;
  i int;
begin
  loop
    -- gen_random_uuid() is cryptographically random; bytes 0-5 and 10-15 carry
    -- no version/variant bits.
    b := uuid_send(gen_random_uuid());
    code := '';
    foreach i in array array[0,1,2,3,4,5,10,11] loop
      code := code || substr(alphabet, 1 + (get_byte(b, i) % 31), 1);
    end loop;
    exit when not exists (select 1 from appointments where booking_code = code);
  end loop;
  return code;
end $$;

alter table appointments add column if not exists booking_code text;

-- Fill in existing appointments
do $$
declare r record;
begin
  for r in select id from appointments where booking_code is null loop
    update appointments set booking_code = gen_booking_code() where id = r.id;
  end loop;
end $$;

-- New appointments (online, calendar, walk-in) get one automatically.
-- security definer so the uniqueness check sees every row, not just the
-- ones the current staff member is allowed to read.
create or replace function appointments_set_booking_code() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.booking_code is null then
    new.booking_code := gen_booking_code();
  end if;
  return new;
end $$;

drop trigger if exists appointments_booking_code on appointments;
create trigger appointments_booking_code before insert on appointments
  for each row execute function appointments_set_booking_code();

create unique index if not exists appointments_booking_code_key on appointments (booking_code);
alter table appointments alter column booking_code set not null;

revoke execute on function gen_booking_code() from public, anon;
revoke execute on function appointments_set_booking_code() from public, anon;
