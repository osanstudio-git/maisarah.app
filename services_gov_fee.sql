-- Government fee paid for the client on this work (used for the DSR and profit)
alter table public.services add column if not exists gov_fee numeric default 0;
