-- One time: the client "abdarhman (riwe)" came from AMER's Ruwi office.
-- The client and its register lines without a partner go under AMER,
-- with "Ruwi office" as the contact at the partner. Safe to run again.
drop table if exists _r;
begin;

create temp table _r (what text, result text) on commit preserve rows;

do $$
declare
  amer_id uuid;
  amer_name text;
  cid uuid;
  cname text;
  n int;
begin
  select count(*) into n from public.b2b_partners where name ilike '%amer%';
  if n <> 1 then raise exception 'Expected one partner named like AMER, found %', n; end if;
  select id, name into amer_id, amer_name from public.b2b_partners where name ilike '%amer%';

  select count(*) into n from public.clients where company_name ilike '%abdarhman%' and company_name ilike '%riwe%';
  if n <> 1 then
    raise exception 'Expected one client named like "abdarhman (riwe)", found %: %', n,
      (select coalesce(string_agg(company_name, ', '), 'none') from public.clients where company_name ilike '%abdarhman%');
  end if;
  select id, company_name into cid, cname from public.clients where company_name ilike '%abdarhman%' and company_name ilike '%riwe%';

  update public.clients c
     set b2b_partner_id = amer_id, b2b_partner_name = amer_name, partner_role = 'b2b', source = 'b2b'
   where c.id = cid and coalesce(c.b2b_partner_name, '') = '';
  get diagnostics n = row_count;
  insert into _r values ('1 client moved to ' || amer_name, cname || ': ' || n);

  -- Its register lines that have no partner yet (by client link, or by the same name)
  update public.dsr_entries d
     set b2b_partner_id = amer_id,
         b2b_partner_name = amer_name,
         partner_contact = concat_ws(' · ', nullif(trim(d.partner_contact), ''), 'Ruwi office')
   where (d.client_id = cid or lower(trim(d.company_name)) = lower(trim(cname)))
     and coalesce(d.b2b_partner_name, '') = '';
  get diagnostics n = row_count;
  insert into _r values ('2 register lines moved to ' || amer_name, n::text);
end $$;

commit;

select what, result from _r
union all
select '3 now: ' || c.company_name,
       concat_ws(' | ', 'partner ' || coalesce(c.b2b_partner_name, '-'), 'role ' || coalesce(c.partner_role, '-'))
  from public.clients c
 where c.company_name ilike '%riwe%'
order by 1;
