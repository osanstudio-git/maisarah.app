-- Sales figures: "Direct work" deals.
-- A work a sales person assigned himself (Assign Work, Register client), with no quotation and not part
-- of any Won lead, now counts as his sale: its fee is the amount, its creation day the won day, and its
-- DSR lines give Collected / Checking. Quotation and Won-lead deals are unchanged, so nothing is counted twice.
-- Works assigned by CRM or a manager do not count for anyone. Safe to run again.

begin;

create or replace function public.sales_deals(p_person uuid default null, p_month date default null, p_from date default null, p_to date default null)
returns table (kind text, deal_id text, ref text, company text, won_at timestamptz, won_in_month boolean,
               amount numeric, collected numeric, checking numeric, collected_in_month numeric, works int)
language plpgsql stable security definer set search_path = public
as $$
declare
  who uuid := coalesce(p_person, auth.uid());
  -- the period: p_from .. p_to (both days included) when given, otherwise one month
  m_from date := coalesce(p_from, date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Muscat')::date))::date);
  m_to date := case when p_to is not null then p_to + 1
                    when p_from is not null then date '9999-12-31'
                    else (date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Muscat')::date)) + interval '1 month')::date end;
begin
  if auth.uid() is null or not public.is_office_person(auth.uid()) then raise exception 'Only staff can see sales'; end if;
  if who <> auth.uid() and not public.has_portal(array['manager', 'crm']) then raise exception 'You can see only your own sales'; end if;

  return query
  with my_leads as (
    select l.id, to_jsonb(l) as j, public.lead_meta(to_jsonb(l) ->> 'notes') as meta
      from public.crm_leads l where to_jsonb(l) ->> 'assigned_to' = who::text
  ),
  quotes as (
    select q.id, q.lead_id, to_jsonb(q) as j from public.quotations q
     where public.quote_is_won(to_jsonb(q))
       -- the lead's owner gets the deal; the maker of the quotation only when no one else owns the lead
       and (q.lead_id in (select id from my_leads)
            or (to_jsonb(q) ->> 'created_by' = who::text
                and not exists (select 1 from public.crm_leads o
                                 where o.id = q.lead_id and coalesce(to_jsonb(o) ->> 'assigned_to', who::text) <> who::text)))
  ),
  deals as (
    select 'quotation'::text as kind, q.id::text as deal_id, coalesce(q.j ->> 'quote_number', '') as ref,
           coalesce(nullif(q.j ->> 'client_name', ''), (select c.company_name from public.clients c where c.id::text = q.j ->> 'client_id'), '') as company,
           coalesce(public.safe_time(q.j ->> 'approved_at'), public.safe_time(q.j ->> 'client_decided_at'), public.safe_time(q.j ->> 'created_at')) as won_at,
           coalesce(nullif(q.j ->> 'total_amount', '')::numeric, nullif(q.j ->> 'subtotal', '')::numeric, 0) as amount,
           q.id as quote,
           array(select s.id from public.services s where s.quotation_id = q.id) as work_ids
      from quotes q
    union all
    select 'lead', l.id::text, coalesce(nullif(l.j ->> 'company_name', ''), l.j ->> 'contact_name', ''),
           coalesce((select c.company_name from public.clients c where c.id::text = l.j ->> 'converted_client_id'), ''),
           coalesce(public.safe_time(l.meta ->> 'closed_at'), public.safe_time(l.j ->> 'converted_at'), public.safe_time(l.j ->> 'updated_at'), public.safe_time(l.j ->> 'created_at')),
           coalesce(nullif(l.j ->> 'estimated_value', '')::numeric, 0),
           null::uuid,
           case when jsonb_typeof(l.meta -> 'work_ids') = 'array' and jsonb_array_length(l.meta -> 'work_ids') > 0
                then array(select s.id from public.services s where s.id::text in (select jsonb_array_elements_text(l.meta -> 'work_ids')))
                -- the work the sales person registered together with the client (saved within the same hour),
                -- never a work that belongs to a quotation, so no money is counted twice
                else array(select s.id from public.services s
                            where s.client_id::text = l.j ->> 'converted_client_id'
                              and s.quotation_id is null
                              and public.safe_time(l.j ->> 'converted_at') is not null
                              and public.safe_time(to_jsonb(s) ->> 'created_at') between public.safe_time(l.j ->> 'converted_at') - interval '1 hour'
                                                                                 and public.safe_time(l.j ->> 'converted_at') + interval '1 hour') end
      from my_leads l
     where lower(coalesce(l.j ->> 'status', '')) in ('accepted', 'won')
       and not exists (select 1 from quotes q where q.lead_id = l.id)
    union all
    -- Direct work: a work the sales person assigned himself (Assign Work, Register client) with no
    -- quotation, that is not already part of anyone's Won lead. Its fee is the deal.
    select 'work', s.id::text, coalesce(s.title, ''),
           coalesce((select c.company_name from public.clients c where c.id = s.client_id), ''),
           public.safe_time(to_jsonb(s) ->> 'created_at'),
           coalesce(nullif(to_jsonb(s) ->> 'charge_amount', '')::numeric, nullif(to_jsonb(s) ->> 'budget', '')::numeric, 0),
           null::uuid,
           array[s.id]
      from public.services s
     where to_jsonb(s) ->> 'assigned_by' = who::text
       and s.quotation_id is null
       and coalesce(s.status::text, '') <> 'cancelled'
       and exists (select 1 from public.profiles p
                    where p.id = who
                      and (p.role::text = 'sales' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'sales'))
       and not exists (
         select 1 from public.crm_leads l
          where lower(coalesce(l.status::text, '')) in ('accepted', 'won')
            and (coalesce(l.notes, '') like '%' || s.id::text || '%'
                 or (to_jsonb(l) ->> 'converted_client_id' = s.client_id::text
                     and public.safe_time(to_jsonb(l) ->> 'converted_at') is not null
                     and public.safe_time(to_jsonb(s) ->> 'created_at') between public.safe_time(to_jsonb(l) ->> 'converted_at') - interval '1 hour'
                                                                        and public.safe_time(to_jsonb(l) ->> 'converted_at') + interval '1 hour')))
  ),
  lines as (
    select distinct d2.deal_id, e.id as line_id,
           public.dsr_line_received(e.status::text, e.paid_amount, e.amount) as received,
           coalesce((to_jsonb(e) ->> 'verified_by_accountant')::boolean, false) as verified,
           coalesce(public.safe_time(to_jsonb(e) ->> 'payment_date'), public.safe_time(to_jsonb(e) ->> 'date')) as paid_on
      from deals d2
      join public.dsr_entries e on (d2.quote is not null and e.quotation_id = d2.quote) or e.service_id = any(d2.work_ids)
  )
  select d.kind, d.deal_id, d.ref, d.company, d.won_at,
         d.won_at is not null and (d.won_at at time zone 'Asia/Muscat')::date >= m_from and (d.won_at at time zone 'Asia/Muscat')::date < m_to,
         -- a deal whose works were all cancelled is worth nothing now
         case when cardinality(d.work_ids) > 0
                   and not exists (select 1 from public.services s where s.id = any(d.work_ids) and coalesce(s.status::text, '') <> 'cancelled')
              then 0 else d.amount end,
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and x.verified), 0),
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and not x.verified), 0),
         coalesce((select sum(x.received) from lines x where x.deal_id = d.deal_id and x.verified
                     and (x.paid_on at time zone 'Asia/Muscat')::date >= m_from and (x.paid_on at time zone 'Asia/Muscat')::date < m_to), 0),
         cardinality(d.work_ids)
    from deals d
   order by d.won_at desc nulls last;
end $$;
revoke all on function public.sales_deals(uuid, date, date, date) from public, anon;
grant execute on function public.sales_deals(uuid, date, date, date) to authenticated;

create or replace function public.sales_team(p_month date default null)
returns table (person uuid, person_name text, won_count int, won_value numeric, collected_in_month numeric, waiting numeric)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.has_portal(array['manager', 'crm']) then raise exception 'Only the manager and CRM can see the team'; end if;
  return query
  with people as (
    select distinct x as person from (
      select (to_jsonb(q) ->> 'created_by')::uuid as x from public.quotations q where public.quote_is_won(to_jsonb(q))
      union all
      select (to_jsonb(l) ->> 'assigned_to')::uuid from public.crm_leads l where lower(coalesce(l.status::text, '')) in ('accepted', 'won')
      union all
      -- sales people with direct works only
      select (to_jsonb(s) ->> 'assigned_by')::uuid from public.services s
       where s.quotation_id is null and coalesce(s.status::text, '') <> 'cancelled'
         and exists (select 1 from public.profiles pr where pr.id::text = to_jsonb(s) ->> 'assigned_by'
                      and (pr.role::text = 'sales' or coalesce(to_jsonb(pr.secondary_roles), '[]'::jsonb) ? 'sales'))
    ) p where x is not null and exists (select 1 from public.profiles pr where pr.id = x)
  )
  select p.person, public.person_name(p.person),
         count(*) filter (where d.won_in_month)::int,
         coalesce(sum(d.amount) filter (where d.won_in_month), 0),
         coalesce(sum(d.collected_in_month), 0),
         coalesce(sum(greatest(d.amount - d.collected, 0)), 0)
    from people p cross join lateral public.sales_deals(p.person, p_month) d
   group by p.person
   order by 4 desc, 2;
end $$;
revoke all on function public.sales_team(date) from public, anon;
grant execute on function public.sales_team(date) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Result: the direct works that now count, with who assigned them
select coalesce(c.company_name, '') as client, s.title as work, s.created_at::date as day,
       to_jsonb(s) ->> 'charge_amount' as fee, p.full_name as sales_person, s.status::text as status
  from public.services s
  join public.profiles p on p.id::text = to_jsonb(s) ->> 'assigned_by'
  left join public.clients c on c.id = s.client_id
 where s.quotation_id is null and coalesce(s.status::text, '') <> 'cancelled'
   and (p.role::text = 'sales' or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ? 'sales')
   and not exists (select 1 from public.crm_leads l
                    where lower(coalesce(l.status::text, '')) in ('accepted', 'won')
                      and (coalesce(l.notes, '') like '%' || s.id::text || '%'
                           or (to_jsonb(l) ->> 'converted_client_id' = s.client_id::text
                               and public.safe_time(to_jsonb(l) ->> 'converted_at') is not null
                               and public.safe_time(to_jsonb(s) ->> 'created_at') between public.safe_time(to_jsonb(l) ->> 'converted_at') - interval '1 hour'
                                                                                  and public.safe_time(to_jsonb(l) ->> 'converted_at') + interval '1 hour')))
 order by p.full_name, s.created_at desc;
