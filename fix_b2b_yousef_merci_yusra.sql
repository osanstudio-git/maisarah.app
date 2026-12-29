-- One time: companies that partners brought were saved under the partner person's name
-- ("youseef irani", "youseef arani", "mohmeed marci", "Yusra"). Each register line has its own CR,
-- so each line is its own company: "<Partner> - CR <CR>", under the partner, as the app names them.
--   * Yosuf Ali Irani: lines named youseef irani / youseef arani
--   * Mohammad Merci:  lines named mohmeed marci
--   * AMER:            the line named Yusra (Yusra works at AMER; contact "Yusra")
-- A line goes to the client with its own CR, or a new client is added when there is none.
-- The partner record "Yusra" is removed (she is AMER staff, not a partner).
-- "abdarhman (riwe)" becomes "Abdarhman (Ruwi Office)".
-- Safe to run again.
drop table if exists _r;
begin;

create temp table _r (what text, result text) on commit preserve rows;

do $$
declare
  spec record;
  pid uuid;
  pname text;
  line record;
  cid uuid;
  newname text;
  col text;
  n int;
begin
  for spec in
    select * from (values
      ('Yosuf Ali Irani', array['youseef irani', 'youseef arani'], 'Yosuf Irani'),
      ('Mohammad Merci',  array['mohmeed marci'],                  'Merci'),
      ('AMER',            array['yusra'],                          'Yusra')
    ) v(partner, old_names, contact)
  loop
    select count(*) into n from public.b2b_partners where lower(trim(name)) = lower(spec.partner);
    if n <> 1 then raise exception 'Expected one partner named %, found %', spec.partner, n; end if;
    select id, name into pid, pname from public.b2b_partners where lower(trim(name)) = lower(spec.partner);

    -- Register lines
    for line in
      select d.id, d.client_id, d.company_name, regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') as cr
        from public.dsr_entries d
       where lower(trim(d.company_name)) = any (spec.old_names)
    loop
      if length(line.cr) <> 7 then
        insert into _r values ('9 line skipped: no 7-digit CR', line.company_name || ' ' || line.id::text);
        continue;
      end if;
      newname := pname || ' - CR ' || line.cr;
      cid := null;
      select c.id into cid from public.clients c
       where regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = line.cr
       order by (c.id = line.client_id) desc limit 1;
      if cid is null then
        cid := gen_random_uuid();
        insert into public.clients (id, company_name, cr_number, source, monthly_billing, b2b_partner_id, b2b_partner_name, partner_role)
        values (cid, newname, line.cr, 'b2b', 0, pid, pname, 'b2b');
        insert into _r values ('2 client added under ' || pname, newname);
      end if;
      update public.dsr_entries d
         set company_name = newname, client_id = cid,
             b2b_partner_id = pid, b2b_partner_name = pname, partner_contact = spec.contact
       where d.id = line.id;
      insert into _r values ('1 line renamed under ' || pname, newname);
    end loop;

    -- Clients with the old name: named by their own CR, under the partner
    update public.clients c
       set company_name = pname || ' - CR ' || regexp_replace(c.cr_number, '\D', '', 'g'),
           b2b_partner_id = pid, b2b_partner_name = pname, partner_role = 'b2b', source = 'b2b'
     where lower(trim(c.company_name)) = any (spec.old_names)
       and length(regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g')) = 7;
    get diagnostics n = row_count;
    insert into _r values ('3 clients renamed under ' || pname, n::text);

    -- Clients of these lines that were named by CR before but had no partner
    update public.clients c
       set b2b_partner_id = pid, b2b_partner_name = pname, partner_role = 'b2b', source = 'b2b'
     where c.company_name like pname || ' - CR %' and coalesce(c.b2b_partner_name, '') = '';
  end loop;

  -- Work cards that keep a copy of the client name
  foreach col in array array['client_name', 'company_name'] loop
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'services' and column_name = col) then
      execute format('update public.services s set %I = c.company_name from public.clients c
                       where c.id = s.client_id and s.%I is distinct from c.company_name
                         and lower(trim(s.%I)) in (''youseef irani'', ''youseef arani'', ''mohmeed marci'', ''yusra'', ''abdarhman (riwe)'')',
                     col, col, col);
      get diagnostics n = row_count;
      if n > 0 then insert into _r values ('4 work names fixed (' || col || ')', n::text); end if;
    end if;
  end loop;

  -- abdarhman (riwe) -> Abdarhman (Ruwi Office)
  update public.clients set company_name = 'Abdarhman (Ruwi Office)' where lower(trim(company_name)) = 'abdarhman (riwe)';
  get diagnostics n = row_count;
  insert into _r values ('5 Abdarhman (Ruwi Office): client', n::text);
  update public.dsr_entries set company_name = 'Abdarhman (Ruwi Office)' where lower(trim(company_name)) = 'abdarhman (riwe)';
  get diagnostics n = row_count;
  insert into _r values ('5 Abdarhman (Ruwi Office): lines', n::text);

  -- Partner record "Yusra": removed when nothing is linked to it
  if exists (select 1 from public.b2b_partners where lower(trim(name)) = 'yusra') then
    if exists (select 1 from public.clients c join public.b2b_partners b on b.id = c.b2b_partner_id where lower(trim(b.name)) = 'yusra')
       or exists (select 1 from public.dsr_entries d join public.b2b_partners b on b.id = d.b2b_partner_id where lower(trim(b.name)) = 'yusra') then
      insert into _r values ('6 partner Yusra NOT removed', 'something is still linked to it');
    else
      begin
        delete from public.b2b_partners where lower(trim(name)) = 'yusra';
        get diagnostics n = row_count;
        insert into _r values ('6 partner Yusra removed', n::text);
      exception when foreign_key_violation then
        insert into _r values ('6 partner Yusra NOT removed', 'another table still points to it');
      end;
    end if;
  else
    insert into _r values ('6 partner Yusra', 'already removed');
  end if;
end $$;

commit;

select what, result from _r
union all
select '7 now: ' || coalesce(c.b2b_partner_name, '-'),
       c.company_name || ' | ' || (select count(*) from public.dsr_entries d where d.client_id = c.id) || ' lines, '
       || (select count(*) from public.services s where s.client_id = c.id) || ' works'
  from public.clients c
 where c.b2b_partner_name in ('Yosuf Ali Irani', 'Mohammad Merci') or c.company_name ilike 'AMER - CR 1690157' or c.company_name ilike 'Abdarhman%'
order by 1, 2;
