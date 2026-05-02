alter table daily_closes add column if not exists clover_tips    numeric;
alter table daily_closes add column if not exists clover_visa    numeric;
alter table daily_closes add column if not exists clover_mc      numeric;
alter table daily_closes add column if not exists clover_interac numeric;
alter table daily_closes add column if not exists clover_amex    numeric;
