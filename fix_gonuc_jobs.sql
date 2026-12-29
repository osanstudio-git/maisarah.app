-- Gonuc Insaat SPC: cancel the extra job JOB-029 and remove the VAT from JOB-030.
-- Safe to run more than once. All or nothing.

begin;

-- 1. JOB-029: automatic copy made when the quotation was accepted on 19 Dec (pending, nobody assigned).
--    Cancelled, not deleted. JOB-030 is the real one.
update client_jobs
set status = 'cancelled',
    description = description || ' [Cancelled 23 Dec: extra copy, JOB-030 is the real job]'
where id = 'eec836ae-f49f-4427-8301-ec34a08ae736'
  and job_number = 'JOB-029'
  and status <> 'cancelled';

-- 2. JOB-030: no VAT on office work
update client_jobs
set vat_amount = 0
where id = 'd98f769f-2e94-4e05-a2fc-efd4a83ae4ac'
  and job_number = 'JOB-030';

commit;

-- Result: all Gonuc jobs
select job_number, service_type, status, amount, vat_amount, created_at::date as made_on, description
from client_jobs
where client_id = 'd505a8b0-d38c-4099-9141-defdeb7eb23b'
order by job_number;
