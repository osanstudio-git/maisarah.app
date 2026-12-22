-- One time: "rahma" is a person at AMER's Ruwi office, not a partner.
-- Her clients and register lines go under the partner AMER, and "Rahma (Ruwi office)"
-- is kept as the contact at the partner on the lines. Safe to run again.
drop table if exists _r;
begin;

create temp table _r (what text, result text) on commit preserve rows;

do $$
declare
  amer_id uuid;
  amer_name text;
  n int;
begin
  select count(*) into n from public.b2b_partners where name ilike '%amer%';
  if n <> 1 then
    raise exception 'Expected one partner named like AMER, found %: %', n,
      (select coalesce(string_agg(name, ', '), 'none') from public.b2b_partners where name ilike '%amer%');
  end if;
  select id, name into amer_id, amer_name from public.b2b_partners where name ilike '%amer%';
  insert into _r values ('0 partner used', amer_name);
  
  -- Register lines given by rahma
  update public.dsr_entries d
     set b2b_partner_id = amer_id,
         b2b_partner_name = amer_name,
         partner_contact = case when coalesce(d.partner_contact, '') ilike '%rahma%' then d.partner_contact
                                else concat_ws(' · ', nullif(trim(d.partner_contact), ''), 'Rahma (Ruwi office)') end
   where lower(trim(d.b2b_partner_name)) = 'rahma';
  get diagnostics n = row_count;
  insert into _r values ('1 register lines moved to ' || amer_name, n::text);

  -- Clients recorded as "via rahma"
  update public.clients c
     set b2b_partner_id = amer_id, b2b_partner_name = amer_name, partner_role = 'b2b', source = 'b2b'
   where lower(trim(c.b2b_partner_name)) = 'rahma';
  get diagnostics n = row_count;
  insert into _r values ('2 clients moved to ' || amer_name, n::text);

  -- A partner record named rahma is left as it is; it is only counted here
  select count(*) into n from public.b2b_partners where lower(trim(name)) = 'rahma';
  insert into _r values ('3 partner records named rahma (left as they are)', n::text);
end $$;

commit;

select what, result from _r
union all
select '4 riwe office now: ' || coalesce(c.company_name, ''),
       concat_ws(' | ', 'partner ' || coalesce(c.b2b_partner_name, '-'), 'role ' || coalesce(c.partner_role, '-'),
                 'portal sent ' || coalesce(to_jsonb(c)->>'portal_access_sent', '-'))
  from public.clients c
 where c.company_name ilike '%riwe%' or regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = '1693294'
order by 1;
