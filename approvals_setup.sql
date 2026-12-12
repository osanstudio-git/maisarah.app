-- Approvals page: save who decided, when and why. Run once in the Supabase SQL Editor.

alter table public.hr_leave_requests
  add column if not exists decided_by text,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text;

alter table public.hr_requests
  add column if not exists decided_by text,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text;

-- Let open pages update by themselves
do $$
declare
  t text;
begin
  foreach t in array array['hr_leave_requests', 'hr_requests', 'hr_leave_balances']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Make the new columns visible to the app straight away
notify pgrst, 'reload schema';
