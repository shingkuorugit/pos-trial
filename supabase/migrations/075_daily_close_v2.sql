-- 075: Daily close v2 — what the new Close screen remembers so a closed day can be reopened exactly as it was.
--   cash_expense_lines  the paid-out receipts, one row each: [{ "note": "Nail files", "amount": 12.00 }]
--   cash_counted        the number typed in the count box (envelope or whole drawer, see cash_mode)
--   cash_mode           'envelope' (count what is taken out, the float goes back) | 'drawer' (count the whole drawer incl. the float)
--   etransfer_checked   ids of the e-transfer slips the closer ticked as seen in the bank
-- Setting app_settings.close_cash_mode picks the mode ('envelope' default = how closing always worked).
-- Safe to re-run.
alter table daily_closes add column if not exists cash_expense_lines jsonb;
alter table daily_closes add column if not exists cash_counted numeric;
alter table daily_closes add column if not exists cash_mode text;
alter table daily_closes add column if not exists etransfer_checked jsonb;
insert into app_settings (key, value) values ('close_cash_mode', 'envelope') on conflict (key) do nothing;
