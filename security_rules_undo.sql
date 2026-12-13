-- ============================================================
-- Puts back the access rules saved by security_rules.sql.
-- Use only if a page stops working, and tell the developer which one.
-- Note: this also brings back the open rules.
-- ============================================================

begin;

do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies p
           where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
             and p.tablename in (select tablename from public.security_policy_backup)
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;

  for r in select * from public.security_policy_backup where permissive = 'PERMISSIVE' loop
    execute format('create policy %I on public.%I for %s to %s %s %s',
      r.policyname, r.tablename, r.cmd,
      (select string_agg(case when x = 'public' then 'public' else quote_ident(x) end, ', ') from unnest(r.roles) x),
      case when r.qual is not null then 'using (' || r.qual || ')' else '' end,
      case when r.with_check is not null then 'with check (' || r.with_check || ')' else '' end);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
