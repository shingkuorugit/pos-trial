alter table daily_close add column if not exists cash_expenses       numeric default 0;
alter table daily_close add column if not exists cash_expenses_notes text;
