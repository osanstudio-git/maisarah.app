-- Check only: how B2B partners, clients and DSR lines are linked today. Changes nothing.
with
norm as (
  select x, regexp_replace(regexp_replace(lower(coalesce(x, '')), '\m(llc|spc|saoc|saog|co|company)\M', '', 'g'), '[^[:alnum:]]', '', 'g') as k
    from (select name as x from public.b2b_partners
          union select to_jsonb(c) ->> 'b2b_partner_name' from public.clients c
          union select to_jsonb(d) ->> 'b2b_partner_name' from public.dsr_entries d) s
   where coalesce(x, '') <> ''
),
p as (
  select b.id::text as id, b.name, n.k,
         coalesce(to_jsonb(b) ->> 'cr_number', '') as cr, coalesce(to_jsonb(b) ->> 'phone', '') as phone
    from public.b2b_partners b join norm n on n.x = b.name
),
cl as (
  select c.id::text as id, c.company_name, coalesce(c.cr_number, '') as cr,
         coalesce(to_jsonb(c) ->> 'b2b_partner_id', '') as pid, coalesce(to_jsonb(c) ->> 'b2b_partner_name', '') as pname,
         coalesce(to_jsonb(c) ->> 'partner_role', '') as prole
    from public.clients c
),
dl as (
  select d.id::text as id, coalesce(d.client_id::text, '') as client_id, d.company_name,
         coalesce(to_jsonb(d) ->> 'b2b_partner_id', '') as pid, coalesce(to_jsonb(d) ->> 'b2b_partner_name', '') as pname
    from public.dsr_entries d
)
-- 1. Every partner: clients and DSR lines linked by id, and by name only
select '1 partner' as what, p.name as name,
       concat_ws(' / ', 'CR ' || nullif(p.cr, ''), 'phone ' || nullif(p.phone, '')) as detail,
       (select count(*) from cl where cl.pid = p.id) || ' clients by id, '
       || (select count(*) from cl join norm n on n.x = cl.pname where cl.pid = '' and n.k = p.k) || ' by name only; '
       || (select count(*) from dl where dl.pid = p.id) || ' DSR lines by id, '
       || (select count(*) from dl join norm n on n.x = dl.pname where dl.pid = '' and n.k = p.k) || ' by name only' as numbers
  from p
union all
-- 2. Partners that look like the same company
select '2 same partner?', string_agg(p.name, '  |  ' order by p.name), '', count(*) || ' partners'
  from p group by p.k having count(*) > 1
union all
-- 3. Partner names written on clients or DSR lines that are not in the partner list
select '3 name not in list', n.x, '',
       (select count(*) from cl where cl.pname = n.x) || ' clients, ' || (select count(*) from dl where dl.pname = n.x) || ' DSR lines'
  from norm n where not exists (select 1 from p where p.k = n.k)
union all
-- 4. DSR lines of a B2B client that do not carry the partner
select '4 DSR line missing partner', cl.company_name, 'client is from ' || cl.pname, count(*) || ' lines'
  from dl join cl on cl.id = dl.client_id
 where cl.pname <> '' and cl.prole <> 'referral' and dl.pname = ''
 group by cl.company_name, cl.pname
union all
-- 5. DSR lines with a partner but no client record
select '5 partner line without client', dl.company_name, 'partner ' || dl.pname, count(*) || ' lines'
  from dl where dl.pname <> '' and dl.client_id = ''
 group by dl.company_name, dl.pname
union all
-- 6. Totals
select '6 totals', 'clients',
       (select count(*) from cl where cl.pname <> '' and cl.prole <> 'referral') || ' B2B, '
       || (select count(*) from cl where cl.prole = 'referral') || ' referred by partner, '
       || (select count(*) from cl where cl.pname = '') || ' direct',
       (select count(*) from dl where dl.pname <> '') || ' DSR lines with partner of ' || (select count(*) from dl) || ' lines'
order by 1, 2;
