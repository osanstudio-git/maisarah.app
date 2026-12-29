-- READ ONLY: every job and quotation that has VAT above 0. Nothing is changed.
-- Office work has no VAT, so each row here is probably wrong.

select
  'job' as what,
  j.job_number as ref,
  c.company_name,
  j.service_type as service,
  j.status,
  j.amount,
  j.vat_amount,
  (j.created_at at time zone 'Asia/Muscat')::timestamp(0) as made_muscat_time
from client_jobs j
left join clients c on c.id = j.client_id
where coalesce(j.vat_amount, 0) > 0

union all

select
  'quotation',
  q.quote_number,
  q.client_name,
  array_to_string(q.services, ', '),
  q.status,
  q.subtotal,
  q.vat_amount,
  (q.created_at at time zone 'Asia/Muscat')::timestamp(0)
from quotations q
where coalesce(q.vat_amount, 0) > 0

order by what, made_muscat_time;
