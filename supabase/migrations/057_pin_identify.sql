-- Staff PIN at checkout: the PIN itself says who is taking payment.
--   kiosk_identify_pin(pin)   front desk: returns {id, name} of the tech whose PIN it is, or null.
--                             Wrong guesses share ONE counter (5 misses lock for a minute).
--   kiosk_set_tech_pin        now refuses a PIN another tech already uses, so a PIN means one person.
-- Safe to re-run.

do $mig$
begin
  if to_regclass('public.kiosk_secrets') is null then
    raise notice 'kiosk_secrets missing (run 201 first): skipping 057';
    return;
  end if;

  execute $f$
  create or replace function kiosk_identify_pin(p_pin text) returns jsonb
  language plpgsql security definer set search_path = public as $b$
  declare r kiosk_secrets; s record; found_id uuid; found_name text;
  begin
    if not app_is_front_desk() then raise exception 'Not allowed'; end if;
    insert into kiosk_secrets (key, salt, hash) values ('pin_lookup', 'x', 'x') on conflict (key) do nothing;
    select * into r from kiosk_secrets where key = 'pin_lookup' for update;
    if r.locked_until is not null and r.locked_until > now() then
      raise exception 'KIOSK_LOCKED: too many wrong tries, wait a minute';
    end if;
    if p_pin is not null and p_pin ~ '^[0-9]{4}$' then
      for s in
        select n.id, n.name, k.salt, k.hash from nail_techs n
          join kiosk_secrets k on k.key = 'tech_pin:' || n.id
         where n.is_active
      loop
        if kiosk_hash(s.salt, p_pin) = s.hash then
          update kiosk_secrets set failed_count = 0, locked_until = null where key = 'pin_lookup';
          return jsonb_build_object('id', s.id, 'name', s.name);
        end if;
      end loop;
    end if;
    update kiosk_secrets
       set failed_count = case when failed_count + 1 >= 5 then 0 else failed_count + 1 end,
           locked_until = case when failed_count + 1 >= 5 then now() + interval '1 minute' else null end
     where key = 'pin_lookup';
    return null;
  end $b$
  $f$;

  execute $f$
  create or replace function kiosk_set_tech_pin(p_tech uuid, p_pin text) returns void
  language plpgsql security definer set search_path = public as $b$
  declare s record;
  begin
    if not app_is_owner() then raise exception 'Owner only'; end if;
    if not exists (select 1 from nail_techs where id = p_tech) then raise exception 'Unknown tech'; end if;
    if p_pin is null or p_pin = '' then
      delete from kiosk_secrets where key = 'tech_pin:' || p_tech;
      update nail_techs set has_pin = false where id = p_tech;
    else
      if p_pin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits'; end if;
      for s in select k.salt, k.hash from kiosk_secrets k
                where k.key like 'tech_pin:%' and k.key <> 'tech_pin:' || p_tech
      loop
        if kiosk_hash(s.salt, p_pin) = s.hash then
          raise exception 'Another person already uses that PIN. Pick a different one.';
        end if;
      end loop;
      perform kiosk_store_secret('tech_pin:' || p_tech, p_pin);
      update nail_techs set has_pin = true where id = p_tech;
    end if;
  end $b$
  $f$;

  revoke all on function kiosk_identify_pin(text) from public, anon;
  grant execute on function kiosk_identify_pin(text) to authenticated;
end
$mig$;
