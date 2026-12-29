-- Remove the 5% VAT that was added automatically to 8 jobs (office work has no VAT).
-- Only vat_amount changes; amount, status and everything else stay as they are.
-- Safe to run more than once. All or nothing.

begin;

update client_jobs
set vat_amount = 0
where job_number in ('JOB-022', 'JOB-024', 'JOB-025', 'JOB-026', 'JOB-028', 'JOB-031', 'JOB-032', 'JOB-034')
  and coalesce(vat_amount, 0) > 0;

commit;

-- Result: any job or quotation that still has VAT (should be empty)
select 'job' as what, job_number as ref, vat_amount from client_jobs where coalesce(vat_amount, 0) > 0
union all
select 'quotation', quote_number, vat_amount from quotations where coalesce(vat_amount, 0) > 0;
