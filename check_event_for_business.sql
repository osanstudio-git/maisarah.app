-- Read only. Finds "Event for Business" in ANY field (name, company, service, notes...) of the tables
-- the sales portal shows. Searches for "event" and "business" together, and for the Arabic "فعالي".
with hits as (
  select 'lead / call number' as saved_in, l.id::text as id, l.created_at::date as day, to_jsonb(l) as j
    from public.crm_leads l
  union all
  select 'work', s.id::text, s.created_at::date, to_jsonb(s) from public.services s
  union all
  select 'DSR line', d.id::text, d.date::date, to_jsonb(d) from public.dsr_entries d
  union all
  select 'quotation', q.id::text, q.created_at::date, to_jsonb(q) from public.quotations q
  union all
  select 'client', c.id::text, c.created_at::date, to_jsonb(c) from public.clients c
  union all
  select 'visit', v.id::text, v.created_at::date, to_jsonb(v) from public.sales_visits v
  union all
  select 'deal (JOB)', j.id::text, j.created_at::date, to_jsonb(j) from public.client_jobs j
)
select saved_in, day, id,
       coalesce(j ->> 'contact_name', j ->> 'title', j ->> 'service_name', j ->> 'client_name', j ->> 'company_name', j ->> 'name', j ->> 'service_type') as name,
       coalesce(j ->> 'company_name', j ->> 'client_name', '') as company,
       coalesce(j ->> 'interested_service', j ->> 'service_name', j ->> 'title', j ->> 'service_type', j ->> 'purpose', '') as service,
       coalesce(j ->> 'estimated_value', j ->> 'amount', j ->> 'charge_amount', j ->> 'total_amount', '') as amount,
       coalesce(j ->> 'status', '') as status,
       coalesce(j ->> 'assigned_to', j ->> 'assigned_by', j ->> 'created_by', j ->> 'rep_id', '') as person_id,
       -- where in the record the words were found (first 200 letters around them)
       substring(j::text from greatest(1, position('vent' in lower(j::text)) - 80) for 200) as found_text
  from hits
 where (lower(j::text) like '%event%' and lower(j::text) like '%business%')
    or j::text like '%فعالي%'
 order by day desc nulls last;
