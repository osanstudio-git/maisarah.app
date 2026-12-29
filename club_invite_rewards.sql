-- Business Club invites:
--  * a friend who joins with a member's invite code gives that member +50 points
--  * the inviter gets a notification in the app (when they have signed in at least once)
--  * the CRM lead of the friend gets source "Referral" and "Referred by" the inviter
-- The rest of club_join is unchanged (100 points for the new member, a CRM lead, the membership).
-- Safe to run again.

begin;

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

  insert into public.business_club_members (
    lead_id, membership_number, full_name, company_name, email, phone, interest,
    member_tier, loyalty_points, referral_code, referred_by, qr_code_token, status, consent_at
  ) values (
    v_lead, public.new_club_number(), left(v_name, 200), nullif(left(trim(p_company), 200), ''), v_email,
    left(p_phone, 30), left(p_interest, 200), 'community', 100,
    'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    v_inviter.id, gen_random_uuid()::text, 'active', now()
  );

  if v_inviter.id is not null then
    update public.business_club_members
    set loyalty_points = coalesce(loyalty_points, 0) + 50
    where id = v_inviter.id;

    if v_inviter.user_id is not null then
      begin
        insert into public.notifications (recipient_id, user_id, type, title, message)
        values (v_inviter.user_id, v_inviter.user_id, 'club_invite',
                'Your friend joined the Business Club / انضم صديقك إلى النادي',
                v_name || ' joined with your invite. +50 points. / ' || v_name || ' انضم بدعوتك. +50 نقطة.');
      exception when others then
        raise warning 'club invite notice: %', sqlerrm; -- the points still count
      end;
    end if;
  end if;
end $$;

grant execute on function public.club_join(text, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;

-- Result: members who invited someone, with how many joined and their points now
select i.full_name as inviter, i.membership_number, i.loyalty_points,
       count(f.id) as friends_joined
from public.business_club_members i
join public.business_club_members f on f.referred_by = i.id
group by i.id, i.full_name, i.membership_number, i.loyalty_points
order by friends_joined desc;
