-- =============================================================
-- Maisarah: Business Club fixes
-- Run once in the Supabase SQL Editor, BEFORE the new app version is used.
-- Safe to run again. It does not delete anything.
--   1. Seats left: anyone can see how many seats are left (not who booked)
--   2. When a workshop's date, time or place changes, or it is cancelled,
--      everyone who booked it is told
--   3. Membership card check: the QR on the card opens a page that says whether
--      the membership is active. It shows only the first name, the number and the level.
-- (Muscat time is fixed in the app only.)
-- =============================================================
begin;

-- 1. Seats left -------------------------------------------------
create or replace function public.club_seats_left()
returns table (event_id uuid, seats_left integer)
language sql stable security definer set search_path = public
as $$
  select e.id, greatest(e.max_attendees - (
           select count(*) from public.club_event_registrations r
            where r.event_id = e.id and r.status <> 'cancelled'), 0)::int
    from public.club_events e
   where e.max_attendees is not null and e.status in ('upcoming', 'ongoing');
$$;
revoke all on function public.club_seats_left() from public;
grant execute on function public.club_seats_left() to anon, authenticated;

-- 2. Notice when a booked workshop changes ---------------------
create or replace function public.notify_club_event_change()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  heading text;
  body text;
  person uuid;
begin
  if new.status::text = 'cancelled' and old.status::text is distinct from 'cancelled' then
    heading := 'Event cancelled · أُلغيت الفعالية';
    body := coalesce(nullif(new.title_ar, '') || ' · ', '') || new.title;
  elsif new.status::text in ('upcoming', 'ongoing')
        and (new.event_date is distinct from old.event_date or coalesce(new.location, '') is distinct from coalesce(old.location, '')) then
    heading := 'Event changed · تغيّرت الفعالية';
    body := concat_ws(' · ', new.title,
                      to_char(new.event_date at time zone 'Asia/Muscat', 'DD Mon YYYY, HH24:MI') || ' (Muscat time)',
                      nullif(new.location, ''));
  else
    return null;
  end if;

  for person in
    select distinct coalesce(r.user_id, m.user_id)
      from public.club_event_registrations r
      left join public.business_club_members m on m.id = r.member_id
     where r.event_id = new.id and r.status = 'registered' and coalesce(r.user_id, m.user_id) is not null
  loop
    insert into public.notifications (sender_id, recipient_id, user_id, title, message, type, ref_table, ref_id)
    values (auth.uid(), person, person, heading, body, 'general', 'club_events', new.id);
  end loop;
  return null;
exception when others then
  -- A notice must never stop the event from being saved
  raise warning 'club event notice: %', sqlerrm;
  return null;
end $$;
revoke all on function public.notify_club_event_change() from public, anon, authenticated;
drop trigger if exists notify_club_event_change on public.club_events;
create trigger notify_club_event_change after update of event_date, location, status on public.club_events
  for each row execute function public.notify_club_event_change();

-- 3. Membership card check -------------------------------------
-- Every card gets a code that cannot be guessed; the QR holds this code, not the member number
update public.business_club_members set qr_code_token = replace(gen_random_uuid()::text, '-', '')
 where coalesce(qr_code_token, '') = '';

create or replace function public.club_card_token()
returns trigger language plpgsql set search_path = public
as $$
begin
  if coalesce(new.qr_code_token, '') = '' then new.qr_code_token := replace(gen_random_uuid()::text, '-', ''); end if;
  return new;
end $$;
drop trigger if exists club_card_token on public.business_club_members;
create trigger club_card_token before insert on public.business_club_members
  for each row execute function public.club_card_token();

create or replace function public.club_check_card(p_token text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce((
    select jsonb_build_object(
      'found', true,
      'valid', m.status = 'active',
      'status', m.status,
      -- first name and the first letter of the last name only
      'name', trim(split_part(trim(m.full_name), ' ', 1) || ' ' ||
                   coalesce(left(nullif(split_part(trim(m.full_name), ' ', 2), ''), 1) || '.', '')),
      'number', m.membership_number,
      'tier', m.member_tier,
      'since', coalesce(m.joined_date::text, m.created_at::date::text))
      from public.business_club_members m
     where length(coalesce(p_token, '')) >= 16 and m.qr_code_token = p_token
     limit 1), jsonb_build_object('found', false));
$$;
revoke all on function public.club_check_card(text) from public;
grant execute on function public.club_check_card(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;

-- Result
select (select count(*) from public.business_club_members where coalesce(qr_code_token, '') <> '') as cards_with_code,
       (select count(*) from public.business_club_members) as members,
       (select count(*) from public.club_events where status in ('upcoming', 'ongoing') and max_attendees is not null) as events_with_seat_limit;
