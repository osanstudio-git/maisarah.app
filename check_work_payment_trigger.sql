-- READ ONLY. Changes nothing.
-- Is the database rule installed that updates a work's payment status (Unpaid / Partly paid / Paid)
-- whenever a DSR payment line is added or changed? Expect 2 rows: dsr_work_payment and services_work_payment.
select t.tgname as rule_name, c.relname as on_table,
       case when t.tgenabled = 'D' then 'OFF' else 'ON' end as state
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
where t.tgname in ('dsr_work_payment', 'services_work_payment')
order by 1;
