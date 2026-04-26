alter table slips        add column if not exists payment_etransfer  numeric default 0;
alter table daily_closes add column if not exists expected_etransfer numeric default 0;
alter table daily_closes add column if not exists actual_etransfer   numeric default 0;
alter table daily_closes add column if not exists variance_etransfer numeric default 0;
