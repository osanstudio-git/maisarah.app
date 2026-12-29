-- Check only: Yusra, Yousef Irani, Mohammad Merci and abdarhman (Ruwi). Changes nothing.
with
pat(k) as (values ('%yusra%'), ('%irani%'), ('%arani%'), ('%merci%'), ('%marci%'), ('%abdarhman%'), ('%riwe%')),
cl as (
  select c.id, c.company_name, coalesce(c.cr_number, '') as cr,
         coalesce(to_jsonb(c) ->> 'b2b_partner_name', '') as pname,
         coalesce(to_jsonb(c) ->> 'partner_role', '') as prole,
         coalesce(to_jsonb(c) ->> 'contact_person', to_jsonb(c) ->> 'contact_name', '') as contact,
         coalesce(to_jsonb(c) ->> 'phone', '') as phone,
         coalesce(to_jsonb(c) ->> 'user_id', to_jsonb(c) ->> 'auth_user_id', '') as login
    from public.clients c
   where exists (select 1 from pat where c.company_name ilike pat.k
                  or coalesce(to_jsonb(c) ->> 'b2b_partner_name', '') ilike pat.k)
)
-- 1. Partners
select '1 partner' as what, b.name as name,
       concat_ws(' | ', 'type ' || coalesce(to_jsonb(b) ->> 'partner_type', to_jsonb(b) ->> 'type', '-'),
                 'contact ' || coalesce(to_jsonb(b) ->> 'contact_name', to_jsonb(b) ->> 'contact_person', '-'),
                 'phone ' || coalesce(to_jsonb(b) ->> 'phone', '-')) as detail,
       (select count(*) from public.clients c where to_jsonb(c) ->> 'b2b_partner_id' = b.id::text) || ' clients, '
       || (select count(*) from public.dsr_entries d where to_jsonb(d) ->> 'b2b_partner_id' = b.id::text) || ' DSR lines' as numbers
  from public.b2b_partners b
 where b.name ilike any (array['%yusra%', '%irani%', '%merci%', '%marci%', '%amer%'])
union all
-- 2. Clients
select '2 client', cl.company_name,
       concat_ws(' | ', 'CR ' || nullif(cl.cr, ''), 'partner ' || nullif(cl.pname, ''), 'role ' || nullif(cl.prole, ''),
                 'contact ' || nullif(cl.contact, ''), 'phone ' || nullif(cl.phone, ''), case when cl.login <> '' then 'HAS LOGIN' end),
       (select count(*) from public.dsr_entries d where d.client_id = cl.id) || ' DSR lines, '
       || (select count(*) from public.services s where to_jsonb(s) ->> 'client_id' = cl.id::text) || ' works'
  from cl
union all
-- 3. DSR lines by name, partner or contact
select '3 DSR line', d.company_name,
       concat_ws(' | ', d.date::text, d.service_name, 'CR ' || nullif(d.cr_number, ''),
                 'partner ' || nullif(to_jsonb(d) ->> 'b2b_partner_name', ''),
                 'contact ' || nullif(to_jsonb(d) ->> 'partner_contact', ''),
                 'by ' || nullif(d.employee_name, '')),
       concat_ws(' | ', 'OMR ' || d.amount::text, d.status::text, case when d.client_id is null then 'NO CLIENT' end)
  from public.dsr_entries d
 where exists (select 1 from pat where d.company_name ilike pat.k
                or coalesce(to_jsonb(d) ->> 'b2b_partner_name', '') ilike pat.k
                or coalesce(to_jsonb(d) ->> 'partner_contact', '') ilike pat.k)
union all
-- 4. Works of those clients
select '4 work', coalesce(to_jsonb(s) ->> 'title', '-'),
       'client ' || cl.company_name,
       concat_ws(' | ', to_jsonb(s) ->> 'status', 'fee ' || coalesce(to_jsonb(s) ->> 'charge_amount', to_jsonb(s) ->> 'budget', '-'))
  from public.services s join cl on to_jsonb(s) ->> 'client_id' = cl.id::text
order by 1, 2;
