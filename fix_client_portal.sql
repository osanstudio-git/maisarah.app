-- =============================================================
-- Maisarah: client portal fix
-- Run once in the Supabase SQL Editor, AFTER the new app version is live.
-- Safe to run again. It does not delete anything.
--   1. Business Club: joining works for a login that has no profile yet
--   2. Clients see a short safe list of their own works, never the full
--      record (internal notes, staff names, reviews stay in the office)
--   3. Clients can no longer add or change works directly
-- =============================================================
begin;

-- 1. Profile first, membership second --------------------------
-- The membership points to the profile, so the profile must exist before it.
create or replace function public.ensure_client_profile()
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
  v_name  text;
  v_type  text := 'club_member';
begin
  if exists (select 1 from public.profiles where id = auth.uid()) then return; end if;

  select lower(u.email), u.raw_user_meta_data ->> 'full_name' into v_email, v_name
    from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Please confirm your email first'; end if;

  -- A staff login without a profile must be repaired by HR, not turned into a client
  if exists (select 1 from public.hr_employees h where lower(h.email) = v_email) then
    raise exception 'This email belongs to a staff member. Please ask HR to repair the account.';
  end if;

  if exists (select 1 from public.clients c where to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text)
     or exists (select 1 from public.business_club_members m
                 where m.client_id is not null
                   and (m.user_id = auth.uid() or (m.user_id is null and lower(m.email) = v_email))) then
    v_type := 'client';
  end if;

  insert into public.profiles (id, email, full_name, role, client_type)
  values (
    auth.uid(), v_email,
    coalesce(nullif(trim(v_name), ''),
             (select m.full_name from public.business_club_members m where lower(m.email) = v_email limit 1),
             split_part(v_email, '@', 1)),
    'client', v_type)
  on conflict do nothing;

  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Another account already uses this email. Please contact Maisarah.';
  end if;
end $$;

-- After login: connect the signed-in person to their membership (by confirmed email)
create or replace function public.club_claim_membership()
returns setof public.business_club_members language plpgsql security definer set search_path = public
as $$
declare v_email text;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return; end if;

  if exists (select 1 from public.business_club_members where lower(email) = v_email and user_id is null) then
    perform public.ensure_client_profile();
    update public.business_club_members set user_id = auth.uid()
     where lower(email) = v_email and user_id is null;
  end if;

  -- A member whose login the office already linked to a client company
  update public.business_club_members m
     set client_id = (select c.id from public.clients c
                       where to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text limit 1)
   where m.user_id = auth.uid() and m.client_id is null
     and exists (select 1 from public.clients c where to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text);

  return query select * from public.business_club_members where user_id = auth.uid() order by created_at limit 1;
end $$;

-- A signed-in person who has not joined yet
create or replace function public.club_join_me()
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
  v_name  text;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise exception 'Please sign in first'; end if;
  perform public.ensure_client_profile();

  if exists (select 1 from public.business_club_members where user_id = auth.uid() or lower(email) = v_email) then
    perform public.club_claim_membership();
    return;
  end if;
  select full_name into v_name from public.profiles where id = auth.uid();

  insert into public.business_club_members (
    user_id, client_id, membership_number, full_name, email, member_tier, loyalty_points,
    referral_code, qr_code_token, status, consent_at
  ) values (
    auth.uid(),
    coalesce(
      (select id from public.clients c where to_jsonb(c) ->> 'portal_user_id' = auth.uid()::text limit 1),
      (select id from public.clients where lower(email) = v_email limit 1)),
    public.new_club_number(), coalesce(nullif(v_name, ''), split_part(v_email, '@', 1)), v_email,
    'community', 100, 'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    gen_random_uuid()::text, 'active', now()
  );
end $$;

revoke all on function public.ensure_client_profile() from public, anon, authenticated;
revoke all on function public.club_claim_membership(), public.club_join_me() from public, anon;
grant execute on function public.club_claim_membership(), public.club_join_me() to authenticated;

-- Nobody calculates this score, so new members no longer get an invented 85
alter table public.business_club_members alter column compliance_health_score drop default;

-- 2. The safe list of the signed-in client's works -------------
create or replace function public.my_works()
returns setof jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id',             j ->> 'id',
    'title',          j ->> 'title',
    'status',         j ->> 'status',
    'department_id',  j ->> 'department_id',
    'charge_amount',  j -> 'charge_amount',
    'budget',         j -> 'budget',
    'payment_status', j ->> 'payment_status',
    'created_at',     j ->> 'created_at',
    'completed_at',   j ->> 'completed_at')
  from (select to_jsonb(s) as j from public.services s
         where s.client_id::text = auth.uid()::text
            or s.client_id::text = any(public.client_records_of(auth.uid()))) w
  where coalesce(j ->> 'status', '') <> 'cancelled'
  order by j ->> 'created_at' desc;
$$;
revoke all on function public.my_works() from public, anon;
grant execute on function public.my_works() to authenticated;

-- 3. The full works table is for staff only --------------------
drop policy if exists "sec: own read" on public.services;
drop policy if exists "sec: own add" on public.services;
drop policy if exists "sec: staff only" on public.services;
-- "Restrictive" also closes any older rule that still lets a client in
create policy "sec: staff only" on public.services as restrictive for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

notify pgrst, 'reload schema';
commit;

-- Result: logins that joined the club but still had no profile.
-- Each one is repaired automatically the next time that person opens the portal.
select count(*) as waiting_for_repair
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
  and exists (select 1 from public.business_club_members m where lower(m.email) = lower(u.email));
