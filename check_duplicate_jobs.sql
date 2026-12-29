-- READ ONLY: clients with 2 or more open jobs that look like the same service.
-- Nothing is changed. One row per job, grouped by client.
--
-- "Same service" ignores capital/small letters and extra words, so
-- "Statutory Audit & Assurance" and "Statutory audit" count as the same (key: audit).
-- auto_from_quote = true  -> made automatically when a quotation was accepted (like JOB-029)
-- auto_from_quote = false -> added by hand (like JOB-030)

with open_jobs as (
  select
    j.id,
    j.job_number,
    j.client_id,
    c.company_name,
    j.service_type,
    j.status,
    j.amount,
    j.vat_amount,
    j.created_at,
    j.quotation_id is not null as auto_from_quote,
    j.assigned_employee is not null as has_employee,
    case
      when lower(j.service_type) like '%audit%' then 'audit'
      when lower(j.service_type) like '%vat%' then 'vat'
      when lower(j.service_type) like '%income tax%' or lower(j.service_type) like '%corporate tax%' then 'income tax'
      when lower(j.service_type) like '%book%' or lower(j.service_type) like '%account%' then 'bookkeeping'
      when lower(j.service_type) like '%liquidat%' then 'liquidation'
      else lower(regexp_replace(j.service_type, '\s+', ' ', 'g'))
    end as service_key
  from client_jobs j
  left join clients c on c.id = j.client_id
  where coalesce(j.status, '') not in ('cancelled', 'completed')
),
counted as (
  select *, count(*) over (partition by client_id, service_key) as same_service_jobs
  from open_jobs
)
select
  company_name,
  service_key,
  same_service_jobs,
  job_number,
  service_type,
  status,
  amount,
  vat_amount,
  auto_from_quote,
  has_employee,
  (created_at at time zone 'Asia/Muscat')::timestamp(0) as made_muscat_time
from counted
where same_service_jobs >= 2
order by company_name, service_key, created_at;
