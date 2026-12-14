-- Adds what the app needs to save receipts
-- Run once in Supabase → SQL Editor. Safe to run again. Nothing is removed.

-- 1. The two missing columns
alter table public.receipts add column if not exists payment_method text;
alter table public.receipts add column if not exists payment_date date;

-- Older receipts keep their own date and way of payment
update public.receipts
set payment_date = coalesce(paid_at, created_at)::date
where payment_date is null;

update public.receipts
set payment_method = case lower(payment_mode)
    when 'cash' then 'Cash'
    when 'pos' then 'POS'
    when 'bank' then 'Bank transfer'
    when 'bank transfer' then 'Bank transfer'
    when 'bank_transfer' then 'Bank transfer'
    else payment_mode
  end
where payment_method is null;

alter table public.receipts alter column payment_date set default current_date;

-- 2. Lets a Sales Register line remember which receipt it came from
alter table public.dsr_entries add column if not exists receipt_id uuid;
alter table public.dsr_entries add column if not exists invoice_id uuid;

-- 3. Links from a receipt to its client, work, invoice and collector, which the
-- accountant's page needs to show them. Old rows are not checked ("not valid").
do $$
declare
  link record;
begin
  for link in
    select * from (values
      ('client_id', 'clients'),
      ('service_id', 'services'),
      ('invoice_id', 'invoices'),
      ('collected_by', 'profiles')
    ) as t(col, target)
  loop
    if not exists (
      select 1
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.contype = 'f' and c.conrelid = 'public.receipts'::regclass and a.attname = link.col
    ) then
      execute format(
        'alter table public.receipts add constraint %I foreign key (%I) references public.%I(id) on delete set null not valid',
        'receipts_' || link.col || '_fkey', link.col, link.target);
    end if;
  end loop;
end $$;

-- Lets the app see the changes straight away
notify pgrst, 'reload schema';
