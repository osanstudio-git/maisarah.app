-- Arthur Sam Investment (CR cancellation): cancel the empty extra job JOB-020 and remove the VAT from JOB-023.
-- Safe to run more than once. All or nothing.

begin;

-- 1. JOB-020: empty first try (amount 0, nobody assigned). Cancelled, not deleted.
update client_jobs j
set status = 'cancelled',
    description = coalesce(j.description, '') || ' [Cancelled: extra copy, JOB-023 is the real job]'
from clients c
where c.id = j.client_id
  and c.company_name ilike 'Arthur Sam Investment%'
  and j.job_number = 'JOB-020'
  and j.status <> 'cancelled';

-- 2. JOB-023: no VAT on office work
update client_jobs j
set vat_amount = 0
from clients c
where c.id = j.client_id
  and c.company_name ilike 'Arthur Sam Investment%'
  and j.job_number = 'JOB-023';

commit;

-- Result: all Arthur Sam jobs
select j.job_number, j.service_type, j.status, j.amount, j.vat_amount, j.description
from client_jobs j
join clients c on c.id = j.client_id
where c.company_name ilike 'Arthur Sam Investment%'
order by j.job_number;
