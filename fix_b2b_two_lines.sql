-- One time: put two B2B register lines under the right partner. Safe to run again.
--   1. "al araimi boulevard" is a branch of OSBIC: the line gets partner OSBIC,
--      and the branch name goes in "Contact at partner".
--   2. "asas (azhraa)" is an ASAS client: the line is linked to that client
--      (found by CR or name, or added under ASAS if there is none).
drop table if exists _r;
begin;

create temp table _r (what text, result text) on commit preserve rows;

do $$
declare
  osbic record;
  asas record;
  line record;
  found_id uuid;
  found_name text;
  n int;
  new_id uuid;
  wanted text;
begin
  select id, name into osbic from public.b2b_partners where lower(trim(name)) = 'osbic' limit 1;
  select id, name into asas from public.b2b_partners where lower(trim(name)) = 'asas service center' limit 1;
  if osbic.id is null then raise exception 'Partner OSBIC not found'; end if;
  if asas.id is null then raise exception 'Partner ASAS Service Center not found'; end if;

  -- 1. al araimi boulevard -> OSBIC
  update public.dsr_entries d
     set b2b_partner_id = osbic.id,
         b2b_partner_name = osbic.name,
         partner_contact = concat_ws(' · ', nullif(trim(d.partner_contact), ''), 'Al Araimi Boulevard branch')
   where lower(trim(d.b2b_partner_name)) = 'al araimi boulevard';
  get diagnostics n = row_count;
  insert into _r values ('1 lines moved to OSBIC', n::text);

  -- Its client (if any, and not already with a partner) also comes under OSBIC
  update public.clients c
     set b2b_partner_id = osbic.id, b2b_partner_name = osbic.name, partner_role = 'b2b', source = 'b2b'
   where c.id in (select d.client_id from public.dsr_entries d
                   where d.b2b_partner_id = osbic.id and d.partner_contact like '%Al Araimi Boulevard branch%' and d.client_id is not null)
     and coalesce(c.b2b_partner_name, '') = '';
  get diagnostics n = row_count;
  insert into _r values ('1 its client put under OSBIC', n::text);

  -- 2. asas (azhraa) -> an ASAS client
  for line in
    select d.id, d.company_name, regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') as cr
      from public.dsr_entries d
     where d.company_name ilike '%azhraa%' and d.client_id is null
  loop
    found_id := null; found_name := null;
    if length(line.cr) = 7 then
      select c.id, c.company_name into found_id, found_name from public.clients c
       where regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = line.cr limit 1;
    end if;
    if found_id is null then
      select count(*) into n from public.clients c where c.company_name ilike '%azhra%';
      if n = 1 then
        select c.id, c.company_name into found_id, found_name from public.clients c where c.company_name ilike '%azhra%';
      elsif n > 1 then
        insert into _r values ('2 not linked: several clients named azhraa', line.company_name);
        continue;
      end if;
    end if;

    if found_id is null then
      wanted := coalesce(nullif(trim(substring(line.company_name from '\(([^)]*)\)')), ''), line.company_name);
      new_id := gen_random_uuid();
      insert into public.clients (id, company_name, cr_number, source, monthly_billing, b2b_partner_id, b2b_partner_name, partner_role)
      values (new_id, initcap(wanted), nullif(line.cr, ''), 'b2b', 0, asas.id, asas.name, 'b2b');
      insert into _r values ('2 client added under ASAS', initcap(wanted));
      found_id := new_id; found_name := initcap(wanted);
    else
      update public.clients c
         set b2b_partner_id = asas.id, b2b_partner_name = asas.name, partner_role = 'b2b', source = 'b2b'
       where c.id = found_id and coalesce(c.b2b_partner_name, '') = '';
      insert into _r values ('2 existing client used', found_name);
    end if;

    update public.dsr_entries d
       set client_id = found_id,
           b2b_partner_id = coalesce(d.b2b_partner_id, asas.id),
           b2b_partner_name = coalesce(nullif(d.b2b_partner_name, ''), asas.name)
     where d.id = line.id;
    insert into _r values ('2 line linked', line.company_name);
  end loop;
end $$;

commit;

select * from _r order by 1;
