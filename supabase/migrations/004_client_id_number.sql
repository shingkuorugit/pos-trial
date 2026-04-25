alter table clients add column if not exists client_id_number bigint;
create unique index if not exists clients_client_id_number_idx
  on clients(client_id_number) where client_id_number is not null;
