-- Business Club points history.
-- Every change of a member's points is written down: how many, why, when and by whom.
--  * a trigger records all changes (joining, invites, staff changes, anything else)
--  * club_join gives the reasons "Welcome points" and "Friend joined with your invite: <name>"
--  * club_adjust_points lets staff add or remove points with a reason
--  * existing members get one first line "Points before the history started" with their current total,
--    so the history always adds up to the total
-- Members see only their own history; staff see all. Safe to run again.

begin;

create table if not exists public.club_points_history (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.business_club_members(id) on delete cascade,
  change      integer not null,
  balance     integer not null,
  reason      text not null default '',
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index if not exists club_points_history_member on public.club_points_history (member_id, created_at desc);

alter table public.club_points_history enable row level security;
drop policy if exists "points history: staff read" on public.club_points_history;
create policy "points history: staff read" on public.club_points_history for select to authenticated
  using ((select public.is_office_person(auth.uid())));
drop policy if exists "points history: own read" on public.club_points_history;
create policy "points history: own read" on public.club_points_history for select to authenticated
  using (exists (select 1 from public.business_club_members m where m.id = member_id and m.user_id = auth.uid()));
-- rows are written only by the trigger below (no insert, update or delete from the app)

-- Writes a line for every change of loyalty_points. The reason comes from app.points_reason when
-- the change was made by club_join or club_adjust_points; otherwise a general reason.
create or replace function public.club_points_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old    integer := case when tg_op = 'INSERT' then 0 else coalesce(old.loyalty_points, 0) end;
  v_new    integer := coalesce(new.loyalty_points, 0);
  v_reason text := nullif(current_setting('app.points_reason', true), '');
begin
  if v_new = v_old then return new; end if;
  insert into public.club_points_history (member_id, change, balance, reason, created_by)
  values (new.id, v_new - v_old, v_new,
          coalesce(v_reason, case when tg_op = 'INSERT' then 'Welcome points' else 'Points changed by the office' end),
          auth.uid());
  perform set_config('app.points_reason', '', true);
  return new;
end $$;

drop trigger if exists club_points_log on public.business_club_members;
create trigger club_points_log
  after insert or update of loyalty_points on public.business_club_members
  for each row execute function public.club_points_log();

-- Staff: add (positive) or remove (negative) points with a reason. Never below 0.
create or replace function public.club_adjust_points(p_member_id uuid, p_change integer, p_reason text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_total integer;
begin
  if auth.uid() is null or not public.is_office_person(auth.uid()) then raise exception 'Only staff can change points'; end if;
  if coalesce(p_change, 0) = 0 then raise exception 'Enter how many points'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write why the points change'; end if;
  perform set_config('app.points_reason', left(trim(p_reason), 200), true);
  update public.business_club_members
     set loyalty_points = greatest(0, coalesce(loyalty_points, 0) + p_change)
   where id = p_member_id
  returning loyalty_points into v_total;
  if v_total is null then raise exception 'Member not found'; end if;
  return v_total;
end $$;
revoke all on function public.club_adjust_points(uuid, integer, text) from public, anon;
grant execute on function public.club_adjust_points(uuid, integer, text) to authenticated;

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

  if v_inviter.id is not null then
    perform set_config('app.points_reason', 'Friend joined with your invite: ' || v_name, true);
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

-- First line for members who already have points, so the history adds up to their total
insert into public.club_points_history (member_id, change, balance, reason, created_at)
select m.id, m.loyalty_points, m.loyalty_points, 'Points before the history started', coalesce(m.created_at, now())
  from public.business_club_members m
 where coalesce(m.loyalty_points, 0) <> 0
   and not exists (select 1 from public.club_points_history h where h.member_id = m.id);

notify pgrst, 'reload schema';
commit;

-- Result: each member's total, and the total of their history lines (the two must be equal)
select m.full_name, m.membership_number, m.loyalty_points as total,
       coalesce(sum(h.change), 0) as history_total, count(h.id) as history_lines
  from public.business_club_members m
  left join public.club_points_history h on h.member_id = m.id
 group by m.id, m.full_name, m.membership_number, m.loyalty_points
 order by m.loyalty_points desc;
