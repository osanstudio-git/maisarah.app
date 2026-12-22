-- Check only: why "Verify & Lock" does not stay. Changes nothing.
-- 1. Rules (policies) on the DSR register that allow UPDATE
select 'policy' as what, policyname as name, cmd as detail,
       left(coalesce(qual, ''), 300) as rule_using,
       left(coalesce(with_check, ''), 300) as rule_check
  from pg_policies
 where schemaname = 'public' and tablename = 'dsr_entries'
union all
-- 2. Triggers on the DSR register
select 'trigger', t.tgname, p.proname, '', ''
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid
 where t.tgrelid = 'public.dsr_entries'::regclass and not t.tgisinternal
union all
-- 3. The accountant's roles (main role and extra roles)
select 'person', coalesce(full_name, ''), role::text,
       coalesce(to_jsonb(p) ->> 'secondary_roles', ''), ''
  from public.profiles p
 where full_name ilike '%shafnas%'
order by 1, 2;
