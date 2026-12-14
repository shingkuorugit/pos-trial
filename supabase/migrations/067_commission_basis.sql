-- 067: commission basis. app_settings.commission_basis = 'before' (default: discounts do not lower a tech's
-- commission) or 'after' (commission on what the client paid). Each slip remembers the rule it was saved under,
-- so changing the setting never rewrites old payslips. Safe to re-run.
alter table slips add column if not exists commission_basis text not null default 'before';
