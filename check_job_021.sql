-- READ ONLY. Changes nothing. What JOB-021 is: service, amount, dates, linked quotation.
select j.job_number, j.status::text as status, j.service_type, j.billing_type, j.amount, j.vat_amount,
       j.description, j.deadline, j.created_at::date as created,
       c.company_name, j.quotation_id,
       (select q.quote_number from quotations q where q.id = j.quotation_id) as quotation
from client_jobs j
left join clients c on c.id = j.client_id
where j.job_number = 'JOB-021';
