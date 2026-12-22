-- Read only: why the work "Feasibility study - AMER - CR 1686031" shows OMR 0.
-- Shows the work, and the register lines of that client, and whether they are joined.
select 'work' as kind, s.id::text, s.title as what, s.created_at::date::text as on_date,
       concat_ws(' | ', 'fee ' || coalesce(to_jsonb(s)->>'charge_amount', '-'), 'budget ' || coalesce(to_jsonb(s)->>'budget', '-'),
                 'pay ' || coalesce(to_jsonb(s)->>'payment_status', '-'), 'status ' || coalesce(s.status::text, '-'),
                 'from ' || coalesce(to_jsonb(s)->>'description', '-')) as details
  from public.services s
  join public.clients c on c.id = s.client_id
 where regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = '1686031'
union all
select 'register line', d.id::text, d.service_name, d.date::text,
       concat_ws(' | ', 'amount ' || coalesce(d.amount::text, '-'), 'status ' || coalesce(d.status::text, '-'),
                 'agreed ' || coalesce(to_jsonb(d)->>'total_agreed_amount', '-'),
                 'joined to work ' || coalesce(d.service_id::text, 'NONE'),
                 'client ' || coalesce(d.client_id::text, 'NONE'),
                 'by ' || coalesce(to_jsonb(d)->>'employee_name', '-'))
  from public.dsr_entries d
 where regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') = '1686031'
order by 1 desc, 4;
