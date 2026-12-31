-- Business Club: the inviter's 50 points are given only after the invited friend confirms the email code.
--  * club_join still saves who invited whom (referred_by) and makes the "Referral" CRM lead, but gives no invite points
--  * when the friend confirms the code, the portal links their login to the membership (user_id is set);
--    a trigger then gives the inviter 50 points once, writes the points history line and sends the notice
--  * invite_points_at marks a friend whose invite was already paid, so it is never paid twice
--  * friends who joined before this change are marked as paid (their inviter already got the points)
-- Safe to run again.
begin;

alter table public.business_club_members add column if not exists invite_points_at timestamptz;

-- Already paid under the old rule (the 50 points were given at joining)
update public.business_club_members
   set invite_points_at = coalesce(created_at, now())
 where referred_by is not null and invite_points_at is null;

create or replace function public.club_join(
  p_full_name text, p_email text, p_phone text, p_company text default null,
  p_interest text default null, p_ref text default null
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email   text := lower(trim(p_email));
  v_name    text := trim(p_full_name);
  v_lead    uuid;
  v_inviter public.business_club_members%rowtype;
begin
  if coalesce(v_name, '') = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Name and a valid email are required';
  end if;

  if exists (select 1 from public.business_club_members where lower(email) = v_email) then
    return; -- already a member: the login email is enough
  end if;

  -- The member whose invite code was used (never the new person themself)
  if nullif(trim(p_ref), '') is not null then
    select * into v_inviter from public.business_club_members
    where referral_code = upper(trim(p_ref)) and lower(email) <> v_email and status = 'active'
    limit 1;
  end if;

  -- A lead for CRM, unless this person is already a lead or a client
  select id into v_lead from public.crm_leads where lower(email) = v_email limit 1;
  if v_lead is null and not exists (select 1 from public.clients where lower(email) = v_email) then
    begin
      insert into public.crm_leads (contact_name, company_name, phone, email, source, interested_service, status, notes)
      values (
        left(v_name, 200), nullif(left(trim(p_company), 200), ''), left(p_phone, 30), v_email,
        case when v_inviter.id is not null then 'Referral' else 'business_club_public' end,
        left(p_interest, 200), 'new',
        case when v_inviter.id is not null
          then 'Joined the Business Club. Invited by ' || v_inviter.full_name || ' (' || v_inviter.membership_number || ')'
               || '<!--CRM_META:' || jsonb_build_object('referred_by', jsonb_strip_nulls(jsonb_build_object(
                    'type', case when v_inviter.client_id is not null then 'client' else 'person' end,
                    'name', v_inviter.full_name,
                    'client_id', v_inviter.client_id,
                    'phone', v_inviter.phone)))::text || '-->'
          else 'Joined the Business Club' end)
      returning id into v_lead;
    exception when others then
      raise warning 'club lead: %', sqlerrm; -- membership must still be created
    end;
  end if;

  perform set_config('app.points_reason',
    case when v_inviter.id is not null then 'Welcome points (invited by ' || v_inviter.full_name || ')' else 'Welcome points' end, true);
  insert into public.business_club_members (
    lead_id, membership_number, full_name, company_name, email, phone, interest,
    member_tier, loyalty_points, referral_code, referred_by, qr_code_token, status, consent_at
  ) values (
    v_lead, public.new_club_number(), left(v_name, 200), nullif(left(trim(p_company), 200), ''), v_email,
    left(p_phone, 30), left(p_interest, 200), 'community', 100,
    'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    v_inviter.id, gen_random_uuid()::text, 'active', now()
  );

  -- The inviter's 50 points come later, when this friend confirms the email code
  -- (trigger club_invite_points below), so a form filled with a made-up email gives nothing.
end $$;
grant execute on function public.club_join(text, text, text, text, text, text) to anon, authenticated;

-- The friend's login is linked only after the email code is confirmed (club_claim_membership)
create or replace function public.club_invite_points()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_inviter public.business_club_members%rowtype;
begin
  if old.user_id is not null or new.user_id is null or new.referred_by is null or new.invite_points_at is not null then
    return new;
  end if;
  new.invite_points_at := now();

  select * into v_inviter from public.business_club_members
   where id = new.referred_by and id <> new.id and status = 'active';
  if v_inviter.id is null then return new; end if; -- inviter removed or not active: no points

  begin
    perform set_config('app.points_reason', 'Friend joined with your invite: ' || new.full_name, true);
    update public.business_club_members
       set loyalty_points = coalesce(loyalty_points, 0) + 50
     where id = v_inviter.id;

    if v_inviter.user_id is not null then
      insert into public.notifications (recipient_id, user_id, type, title, message)
      values (v_inviter.user_id, v_inviter.user_id, 'club_invite',
              'Your friend joined the Business Club / انضم صديقك إلى النادي',
              new.full_name || ' joined with your invite. +50 points. / ' || new.full_name || ' انضم بدعوتك. +50 نقطة.');
    end if;
  exception when others then
    raise warning 'club invite points: %', sqlerrm; -- the friend's sign-in must still work
  end;
  return new;
end $$;

drop trigger if exists club_invite_points on public.business_club_members;
create trigger club_invite_points
  before update of user_id on public.business_club_members
  for each row execute function public.club_invite_points();

notify pgrst, 'reload schema';
commit;

-- Result: friends who joined with an invite, and whether their inviter has been paid
select f.full_name as friend, f.email, i.full_name as invited_by,
       case when f.invite_points_at is not null then 'paid' when f.user_id is null then 'waiting for email code' else 'not paid' end as invite_points,
       f.created_at::date as joined
  from public.business_club_members f
  join public.business_club_members i on i.id = f.referred_by
 order by f.created_at desc;
