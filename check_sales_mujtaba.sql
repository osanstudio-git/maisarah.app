-- =============================================================
-- Maisarah: check how Mujtaba's sales connect (quotation, lead, work, payment)
-- Only reads. It changes nothing.
-- One row for each quotation he made or that belongs to his lead,
-- and one row for each lead of his marked Won (saved as "accepted" or "won").
--   lead_linked           yes = the quotation is tied to a lead
--   works_linked          works made from this quotation (or, for a lead, works of its client)
--   register_lines        Sales Register lines of those works
--   paid_in_register      money entered as paid on those lines
--   paid_verified         of that, what Accounts verified
--   client_works / client_paid_verified   all works of the same company, and their verified payments
--                         (shows money that came in even when the work is not tied to the quotation)
-- =============================================================
with me as (
  select p.id from public.profiles p
   where lower(coalesce(to_jsonb(p) ->> 'full_name', '')) like '%mujtaba%'
),
q as (
  select x.id::text as id, to_jsonb(x) as j
    from public.quotations x
   where (to_jsonb(x) ->> 'created_by') in (select id::text from me)
      or (to_jsonb(x) ->> 'lead_id') in (
           select l.id::text from public.crm_leads l where (to_jsonb(l) ->> 'assigned_to') in (select id::text from me))
),
l as (
  select x.id::text as id, to_jsonb(x) as j
    from public.crm_leads x
   where (to_jsonb(x) ->> 'assigned_to') in (select id::text from me)
     and lower(trim(coalesce(to_jsonb(x) ->> 'status', ''))) in ('won', 'accepted', 'converted', 'closed_won')
),
q_works as (
  select q.id as q_id, s.id::text as work_id
    from q join public.services s on (to_jsonb(s) ->> 'quotation_id') = q.id
   where coalesce(s.status::text, '') <> 'cancelled'
),
l_works as (
  select l.id as l_id, s.id::text as work_id
    from l join public.services s on s.client_id::text = (l.j ->> 'converted_client_id')
   where coalesce(s.status::text, '') <> 'cancelled'
),
money as (
  select d.service_id::text as work_id,
         count(*) as lines,
         sum(public.dsr_line_received(d.status::text, d.paid_amount, d.amount)) as paid,
         sum(case when coalesce((to_jsonb(d) ->> 'verified_by_accountant')::boolean, false)
                  then public.dsr_line_received(d.status::text, d.paid_amount, d.amount) else 0 end) as verified
    from public.dsr_entries d
   where d.service_id is not null
   group by d.service_id
),
client_money as (
  select s.client_id::text as client, count(distinct s.id) as works,
         coalesce(sum(m.verified), 0) as verified
    from public.services s left join money m on m.work_id = s.id::text
   where coalesce(s.status::text, '') <> 'cancelled'
   group by s.client_id
)
select 'quotation' as kind,
       coalesce(q.j ->> 'quote_number', '') as ref,
       coalesce(nullif(q.j ->> 'client_name', ''), (select c.company_name from public.clients c where c.id::text = q.j ->> 'client_id'), '') as company,
       coalesce(q.j ->> 'total_amount', '') as amount,
       coalesce(q.j ->> 'status', '') as status,
       left(coalesce(q.j ->> 'created_at', ''), 10) as date,
       case when coalesce(q.j ->> 'lead_id', '') <> '' then 'yes' else 'no' end as lead_linked,
       (select count(*) from q_works w where w.q_id = q.id) as works_linked,
       coalesce((select sum(m.lines) from q_works w join money m on m.work_id = w.work_id where w.q_id = q.id), 0) as register_lines,
       coalesce((select sum(m.paid) from q_works w join money m on m.work_id = w.work_id where w.q_id = q.id), 0) as paid_in_register,
       coalesce((select sum(m.verified) from q_works w join money m on m.work_id = w.work_id where w.q_id = q.id), 0) as paid_verified,
       coalesce((select cm.works from client_money cm where cm.client = q.j ->> 'client_id'), 0) as client_works,
       coalesce((select cm.verified from client_money cm where cm.client = q.j ->> 'client_id'), 0) as client_paid_verified
  from q
union all
select 'won lead',
       coalesce(nullif(l.j ->> 'company_name', ''), l.j ->> 'contact_name', ''),
       coalesce((select c.company_name from public.clients c where c.id::text = l.j ->> 'converted_client_id'), ''),
       coalesce(l.j ->> 'estimated_value', ''),
       coalesce(l.j ->> 'status', ''),
       left(coalesce(l.j ->> 'converted_at', l.j ->> 'updated_at', l.j ->> 'created_at', ''), 10),
       case when exists (select 1 from q where q.j ->> 'lead_id' = l.id) then 'has quotation' else 'no quotation' end,
       (select count(*) from l_works w where w.l_id = l.id),
       coalesce((select sum(m.lines) from l_works w join money m on m.work_id = w.work_id where w.l_id = l.id), 0),
       coalesce((select sum(m.paid) from l_works w join money m on m.work_id = w.work_id where w.l_id = l.id), 0),
       coalesce((select sum(m.verified) from l_works w join money m on m.work_id = w.work_id where w.l_id = l.id), 0),
       coalesce((select cm.works from client_money cm where cm.client = l.j ->> 'converted_client_id'), 0),
       coalesce((select cm.verified from client_money cm where cm.client = l.j ->> 'converted_client_id'), 0)
  from l
order by 1 desc, 6 desc;
