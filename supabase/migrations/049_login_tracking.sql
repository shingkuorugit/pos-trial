-- 049: optional staff sign-in history (Admin → Security → Activity log options).
-- staff_devices remembers which devices / networks each login has used so the server can flag a
-- device that is new for that person. RLS on with no policies: only the server (service role,
-- api/_lib/loginEvent.mjs) uses it. Sign-ins themselves are rows in the owner's activity log
-- (entity 'login'). Off unless app_settings.login_tracking = 'true'. Safe to re-run.
create table if not exists staff_devices (
  user_id    uuid not null references auth.users(id) on delete cascade,
  device_id  text not null,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  user_agent text,
  last_ip    text,
  ips        text[] not null default '{}',
  logins     integer not null default 1,
  primary key (user_id, device_id)
);
alter table staff_devices enable row level security;

do $$
begin
  if to_regclass('public.activity_log') is not null then
    alter table activity_log drop constraint if exists activity_log_entity_check;
    alter table activity_log add constraint activity_log_entity_check
      check (entity in ('appointment', 'slip', 'shift', 'user', 'export', 'login'));
  end if;
end $$;
