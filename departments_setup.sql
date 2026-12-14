-- Departments and department heads
-- Run once in Supabase → SQL Editor. Safe to run again.

-- People who also work in a second department, and the departments a person heads
alter table public.profiles add column if not exists extra_departments text[] not null default '{}';
alter table public.profiles add column if not exists head_of text[] not null default '{}';

-- Why a work was sent back, and why a work is late
alter table public.services add column if not exists review_note text;
alter table public.services add column if not exists delay_note text;

-- Only a manager or HR can set these, so nobody can make themselves a department head
create or replace function public.guard_profile_departments()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- Server functions and the SQL editor have no signed-in user
  if auth.uid() is null or exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and (p.role::text in ('manager', 'hr')
            or coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) ?| array['manager', 'hr'])
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.extra_departments := '{}';
    new.head_of := '{}';
  elsif new.extra_departments is distinct from old.extra_departments
     or new.head_of is distinct from old.head_of then
    raise exception 'Only HR or a manager can change departments';
  end if;
  return new;
end $$;

drop trigger if exists guard_profile_departments on public.profiles;
create trigger guard_profile_departments before insert or update on public.profiles
  for each row execute function public.guard_profile_departments();

-- Lets the app see the new columns straight away
notify pgrst, 'reload schema';
