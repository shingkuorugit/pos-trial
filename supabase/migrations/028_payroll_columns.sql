-- 028 — Payroll columns the app saves (tech name snapshot, service revenue).
-- They were only in schema.sql, so a salon set up from the migrations would
-- fail to generate payroll. Safe to run more than once.
alter table payroll_line_items add column if not exists tech_name     text;
alter table payroll_line_items add column if not exists total_revenue numeric(10,2) not null default 0;
