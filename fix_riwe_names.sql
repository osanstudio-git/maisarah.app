-- One time: three AMER companies were saved with the office name "(riwe ofiice )".
-- Each becomes "AMER - CR <its CR>", as the app names a partner client known only by CR.
--   * Register lines: the name follows the line's own CR.
--   * A line linked to a client with another CR is linked to the client with its CR,
--     or a client "AMER - CR ..." is added under AMER when there is none.
--   * Clients: renamed, and the office name is cleared from the representative fields.
-- Safe to run again.
drop table if exists _r;
begin;

create temp table _r (what text, result text) on commit preserve rows;

do $$
declare
  amer_id uuid;
  amer_name text;
  line record;
  cid uuid;
  col text;
  n int;
begin
  select count(*) into n from public.b2b_partners where name ilike '%amer%';
  if n <> 1 then raise exception 'Expected one partner named like AMER, found %', n; end if;
  select id, name into amer_id, amer_name from public.b2b_partners where name ilike '%amer%';

  -- Register lines
  for line in
    select d.id, d.client_id, regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') as cr
      from public.dsr_entries d
     where d.company_name ilike '%riwe ofiice%'
  loop
    if length(line.cr) <> 7 then
      insert into _r values ('1 line skipped: no 7-digit CR', line.id::text);
      continue;
    end if;
    cid := null;
    select c.id into cid from public.clients c
     where regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = line.cr
     order by (c.id = line.client_id) desc limit 1;
    if cid is null then
      cid := gen_random_uuid();
      insert into public.clients (id, company_name, cr_number, source, monthly_billing, b2b_partner_id, b2b_partner_name, partner_role)
      values (cid, amer_name || ' - CR ' || line.cr, line.cr, 'b2b', 0, amer_id, amer_name, 'b2b');
      insert into _r values ('2 client added', amer_name || ' - CR ' || line.cr);
    end if;
    update public.dsr_entries d
       set company_name = amer_name || ' - CR ' || line.cr, client_id = cid
     where d.id = line.id;
    insert into _r values ('1 line renamed', amer_name || ' - CR ' || line.cr
      || case when line.client_id is distinct from cid then ' (client link fixed)' else '' end);
  end loop;

  -- Clients still named after the office
  update public.clients c
     set company_name = amer_name || ' - CR ' || regexp_replace(c.cr_number, '\D', '', 'g')
   where c.company_name ilike '%riwe ofiice%'
     and length(regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g')) = 7;
  get diagnostics n = row_count;
  insert into _r values ('3 clients renamed', n::text);

  -- The office name was also saved as the representative
  foreach col in array array['representative_name', 'contact_name', 'contact_person', 'name'] loop
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'clients' and column_name = col) then
      execute format('update public.clients set %I = null where %I ilike %L', col, col, '%riwe ofiice%');
      get diagnostics n = row_count;
      if n > 0 then insert into _r values ('4 representative cleared (' || col || ')', n::text); end if;
    end if;
  end loop;
end $$;

commit;

select what, result from _r
union all
select '5 now: ' || c.company_name, 'partner ' || coalesce(c.b2b_partner_name, '-')
  from public.clients c
 where c.company_name ilike '%riwe%' or c.company_name ilike 'AMER - CR%'
order by 1;
