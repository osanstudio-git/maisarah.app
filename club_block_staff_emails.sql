-- Business Club: staff emails cannot be used in the Club form.
--  * club_is_staff_email tells the form (yes or no) before any code is sent
--  * a trigger refuses a new membership for a staff email, so no CRM lead is made for it either
--  * an email counts as staff when its login has a staff role, or when it is in the HR employee
--    records and has no client login
-- It does not change or delete any existing member. Safe to run again.
begin;

create or replace function public.club_is_staff_email(p_email text)
returns boolean language sql stable security definer set search_path = public
as $$
  with login as (
    select p.role::text as role, coalesce(to_jsonb(p.secondary_roles), '[]'::jsonb) as more
      from auth.users u join public.profiles p on p.id = u.id
     where lower(u.email) = lower(trim(p_email))
  )
  select case
    when exists (select 1 from login) then exists (
      select 1 from login
       where role is distinct from 'client'
          or more ?| array['manager','hr','accountant','employee','department_head','crm','sales','b2b_coordinator'])
    else exists (select 1 from public.hr_employees h where lower(trim(h.email)) = lower(trim(p_email)))
  end;
$$;
revoke all on function public.club_is_staff_email(text) from public;
grant execute on function public.club_is_staff_email(text) to anon, authenticated;

create or replace function public.club_refuse_staff_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.club_is_staff_email(new.email) then
    raise exception 'club_staff_email';
  end if;
  return new;
end $$;

drop trigger if exists club_refuse_staff_email on public.business_club_members;
create trigger club_refuse_staff_email
  before insert on public.business_club_members
  for each row execute function public.club_refuse_staff_email();

notify pgrst, 'reload schema';
commit;

-- Result: staff emails that are already Club members (nothing is changed). No rows = none.
select full_name, email, membership_number, status, created_at::date as joined
  from public.business_club_members
 where public.club_is_staff_email(email)
 order by created_at;
