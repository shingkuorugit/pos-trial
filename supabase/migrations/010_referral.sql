-- Referral program
alter table clients add column if not exists referral_credits int not null default 0;
alter table slips add column if not exists referral_referrer_id uuid references clients(id);
alter table slips add column if not exists referral_credits_used int not null default 0;
alter table slips add column if not exists referral_discount_amount numeric not null default 0;
