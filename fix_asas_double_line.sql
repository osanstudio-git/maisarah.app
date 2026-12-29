-- ASAS SERVICE SAFA (CR 1685790), Feasibility Study, 3 Nov, OMR 30, paid 5 Nov.
-- The same payment was saved twice, 0.4 seconds apart on 7 Dec (a double click).
-- The two rows are the same in every column except: 8bbb841c has the Tally invoice marked as created.
-- KEEP 8bbb841c (with the invoice), REMOVE a79e3553 (the extra copy without the invoice).
-- Removes it only while the kept row exists and both still match. Safe to run again.

begin;

delete from dsr_entries x
where x.id = 'a79e3553-090a-4a1a-a2bb-33f56bfe354f'
  and exists (
    select 1 from dsr_entries k
    where k.id = '8bbb841c-ad27-4e3b-a8d6-5d4356115d46'
      and k.cr_number = x.cr_number and k.date = x.date and k.amount = x.amount
      and k.service_name = x.service_name and k.status = x.status
  );

commit;

-- Result: one row left for CR 1685790 on 3 Nov
select d.id, d.company_name, d.service_name, d.date, d.cr_number, d.amount, d.status::text as status,
       d.payment_date, d.invoice_issued
from dsr_entries d
where d.cr_number = '1685790'
order by d.date;
