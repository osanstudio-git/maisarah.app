-- 1) Store the amount collected, so Partial payments are kept (run this first)
alter table public.dsr_entries add column if not exists paid_amount numeric default 0;

-- 2) Old entries: Paid and Partial rows keep "amount" as the collected amount
update public.dsr_entries
set paid_amount = coalesce(amount, 0)
where status in ('Paid', 'Partial')
  and (paid_amount is null or paid_amount = 0);

update public.dsr_entries set paid_amount = 0 where status = 'Unpaid' and paid_amount is null;

-- 3) CHECKS (run these one by one and look at the numbers)

-- 3a) Paid or Partial but no payment date (the system uses the work date for these)
select count(*) as paid_without_payment_date
from public.dsr_entries
where status in ('Paid', 'Partial') and (payment_date is null or payment_date::text = '');

-- 3b) Payment date earlier than the work date (probably a typing mistake)
select id, date, payment_date, company_name, service_name, amount, status
from public.dsr_entries
where status in ('Paid', 'Partial')
  and payment_date is not null and payment_date::text <> ''
  and payment_date::text < date::text
order by date desc;

-- 3c) Entries that moved to another month between work and payment (these change month in the reports)
select to_char(date::date, 'YYYY-MM') as work_month,
       to_char(payment_date::date, 'YYYY-MM') as paid_month,
       count(*) as entries, sum(amount) as amount
from public.dsr_entries
where status in ('Paid', 'Partial') and payment_date is not null and payment_date::text <> ''
  and to_char(date::date, 'YYYY-MM') <> to_char(payment_date::date, 'YYYY-MM')
group by 1, 2 order by 1, 2;

-- 3d) OPTIONAL: fill the missing payment dates from the work date
-- update public.dsr_entries set payment_date = date
-- where status in ('Paid', 'Partial') and (payment_date is null or payment_date::text = '');
