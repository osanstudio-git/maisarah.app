-- Read only. Converted leads whose "Open client" button points at a client the CRM cannot show.
-- Part 1: every converted lead, and what happened to its client.
select l.contact_name,
       l.company_name                         as lead_company,
       l.status::text                         as lead_status,
       l.converted_at::date                   as converted_on,
       l.converted_client_id,
       case
         when l.converted_client_id is null then 'NO CLIENT LINKED'
         when c.id is null                  then 'CLIENT DELETED (id not found)'
         when coalesce((to_jsonb(c) ->> 'is_archived')::boolean, false) then 'CLIENT ARCHIVED'
         else 'OK'
       end                                    as problem,
       coalesce(to_jsonb(c) ->> 'company_name', to_jsonb(c) ->> 'name') as client_now,
       coalesce(to_jsonb(c) ->> 'cr_number', to_jsonb(c) ->> 'registration_number') as client_cr,
       -- a live client with the same name or email, to relink to
       (select string_agg(coalesce(to_jsonb(c2) ->> 'company_name', to_jsonb(c2) ->> 'name') || ' [' || c2.id || ']', ' | ')
          from public.clients c2
         where coalesce((to_jsonb(c2) ->> 'is_archived')::boolean, false) = false
           and c2.id is distinct from l.converted_client_id
           and (lower(coalesce(to_jsonb(c2) ->> 'company_name', to_jsonb(c2) ->> 'name', '')) in (lower(coalesce(l.company_name, '')), lower(coalesce(l.contact_name, '')))
                or (l.email is not null and lower(to_jsonb(c2) ->> 'email') = lower(l.email)))) as live_match
from public.crm_leads l
left join public.clients c on c.id = l.converted_client_id
where l.converted_client_id is not null or l.status::text = 'won'
order by (case when c.id is null or coalesce((to_jsonb(c) ->> 'is_archived')::boolean, false) then 0 else 1 end),
         l.converted_at desc nulls last;

-- Part 2: the rules on the clients table (who may read client records)
select policyname, permissive, cmd, roles, qual
from pg_policies
where schemaname = 'public' and tablename = 'clients'
order by policyname;
