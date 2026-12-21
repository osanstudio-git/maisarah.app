-- =============================================================
-- Maisarah: a department head completes their own works without the manager
-- Run once in the Supabase SQL Editor, after portal_security_fixes.sql. Safe to run again.
-- =============================================================
begin;

-- May the signed-in person complete this work? The head of the department, also for the
-- head's own work. A department with no head has nobody to approve, so its employees
-- complete their own works, as before.
create or replace function public.can_approve_work(p_title text, p_department text, p_employee uuid)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare heads uuid[];
begin
  if auth.uid() is null then return true; end if;   -- server functions and the SQL editor
  if public.has_portal(array['manager']) then return true; end if;
  heads := public.department_heads(public.work_department(p_title, p_department));
  if cardinality(heads) = 0 then return true; end if;
  return auth.uid() = any(heads);
end $$;
revoke all on function public.can_approve_work(text, text, uuid) from public, anon, authenticated;

commit;

select 'head completes own work' as result, true as done;
