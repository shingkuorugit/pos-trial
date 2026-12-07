-- 056: who collected the payment. With "Ask each tech for their PIN" switched on, the tech takes the
-- payment by entering their own PIN before the total is shown (walk-in Checkout). Their name is kept
-- on the slip so the owner can see who collected the money for which client.
-- No existing data is changed. Safe to re-run.
do $$
begin
  if to_regclass('public.slips') is not null then
    alter table slips add column if not exists collected_by_tech_id uuid references nail_techs(id) on delete set null;
    alter table slips add column if not exists collected_by_name text;
  end if;
end $$;
