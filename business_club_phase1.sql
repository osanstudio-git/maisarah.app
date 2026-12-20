-- =========================================================================
-- MAISARAH BUSINESS CLUB — PHASE 1
-- Run the whole file once in the Supabase SQL Editor. Safe to run again,
-- but then also run fix_client_portal.sql again: it holds the newer join functions.
--   1. Stops users from changing their own role
--   2. Public join (no duplicates) and password-free login support
--   3. Event booking with seat limit and deadline
--   4. Safe access rules: club members only see club content
-- =========================================================================

BEGIN;

ALTER TABLE public.business_club_members ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
ALTER TABLE public.business_club_members ADD COLUMN IF NOT EXISTS interest TEXT;

-- ---------- Who is who ----------
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['manager','crm','sales','b2b_coordinator','department_head','employee','accountant','hr']);
$$;

CREATE OR REPLACE FUNCTION public.is_club_editor()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['manager','crm','sales']);
$$;

-- A person who joined from the public page and is not a client or staff
CREATE OR REPLACE FUNCTION public.is_club_only()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'client' AND p.client_type = 'club_member'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.business_club_members m
    WHERE m.user_id = auth.uid() AND m.client_id IS NOT NULL
  );
$$;

-- ---------- 1. Only HR or a manager can give or change roles ----------
CREATE OR REPLACE FUNCTION public.guard_profile_roles()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Server functions and the SQL editor have no signed-in user
  IF auth.uid() IS NULL OR public.has_any_role(ARRAY['manager','hr']) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'client';
    NEW.secondary_roles := '{}';
  ELSIF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.secondary_roles IS DISTINCT FROM OLD.secondary_roles
     OR NEW.client_type IS DISTINCT FROM OLD.client_type THEN
    RAISE EXCEPTION 'Only HR or a manager can change roles';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_profile_roles ON public.profiles;
CREATE TRIGGER guard_profile_roles
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_profile_roles();

-- ---------- 2a. A new club sign-up always gets a member profile, never a staff one ----------
CREATE OR REPLACE FUNCTION public.handle_club_signup()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.raw_user_meta_data->>'club_signup' = 'true' THEN
    BEGIN
      INSERT INTO public.profiles (id, email, full_name, role, client_type)
      VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'full_name', 'client', 'club_member')
      ON CONFLICT (id) DO UPDATE SET role = 'client', client_type = 'club_member';
    EXCEPTION WHEN others THEN
      RAISE WARNING 'club signup profile: %', SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_handle_club_signup ON auth.users;
CREATE TRIGGER zz_handle_club_signup
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_club_signup();

-- ---------- 2b. Join from the public page (one membership per email) ----------
CREATE OR REPLACE FUNCTION public.new_club_number()
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n TEXT;
BEGIN
  LOOP
    n := 'MBC-' || to_char(now(), 'YYYY') || '-' || lpad(floor(random() * 100000)::text, 5, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.business_club_members WHERE membership_number = n);
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.club_join(
  p_full_name TEXT, p_email TEXT, p_phone TEXT, p_company TEXT DEFAULT NULL,
  p_interest TEXT DEFAULT NULL, p_ref TEXT DEFAULT NULL
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(trim(p_email));
  v_name  TEXT := trim(p_full_name);
  v_lead  UUID;
BEGIN
  IF coalesce(v_name, '') = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Name and a valid email are required';
  END IF;

  IF EXISTS (SELECT 1 FROM public.business_club_members WHERE lower(email) = v_email) THEN
    RETURN; -- already a member: the login email is enough
  END IF;

  -- A lead for CRM, unless this person is already a lead or a client
  SELECT id INTO v_lead FROM public.crm_leads WHERE lower(email) = v_email LIMIT 1;
  IF v_lead IS NULL AND NOT EXISTS (SELECT 1 FROM public.clients WHERE lower(email) = v_email) THEN
    BEGIN
      INSERT INTO public.crm_leads (contact_name, company_name, phone, email, source, interested_service, status, notes)
      VALUES (left(v_name, 200), nullif(left(trim(p_company), 200), ''), left(p_phone, 30), v_email,
              'business_club_public', left(p_interest, 200), 'new',
              'Joined the Business Club' || coalesce('. Invited with code ' || nullif(left(p_ref, 40), ''), ''))
      RETURNING id INTO v_lead;
    EXCEPTION WHEN others THEN
      RAISE WARNING 'club lead: %', SQLERRM; -- membership must still be created
    END;
  END IF;

  INSERT INTO public.business_club_members (
    lead_id, membership_number, full_name, company_name, email, phone, interest,
    member_tier, loyalty_points, referral_code, referred_by, qr_code_token, status, consent_at
  ) VALUES (
    v_lead, public.new_club_number(), left(v_name, 200), nullif(left(trim(p_company), 200), ''), v_email,
    left(p_phone, 30), left(p_interest, 200), 'community', 100,
    'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    (SELECT id FROM public.business_club_members WHERE referral_code = p_ref LIMIT 1),
    gen_random_uuid()::text, 'active', now()
  );
END $$;

-- After login: connect the signed-in person to their membership (by confirmed email)
CREATE OR REPLACE FUNCTION public.club_claim_membership()
RETURNS SETOF public.business_club_members LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email TEXT;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RETURN; END IF;

  UPDATE public.business_club_members SET user_id = auth.uid()
  WHERE lower(email) = v_email AND user_id IS NULL;

  IF FOUND THEN
    INSERT INTO public.profiles (id, email, full_name, role, client_type)
    SELECT auth.uid(), v_email, m.full_name, 'client', 'club_member'
    FROM public.business_club_members m WHERE m.user_id = auth.uid() LIMIT 1
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN QUERY SELECT * FROM public.business_club_members WHERE user_id = auth.uid() ORDER BY created_at LIMIT 1;
END $$;

-- A signed-in client who has not joined yet
CREATE OR REPLACE FUNCTION public.club_join_me()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT;
  v_name TEXT;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF EXISTS (SELECT 1 FROM public.business_club_members WHERE user_id = auth.uid() OR lower(email) = v_email) THEN
    PERFORM public.club_claim_membership();
    RETURN;
  END IF;
  SELECT full_name INTO v_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.business_club_members (
    user_id, client_id, membership_number, full_name, email, member_tier, loyalty_points,
    referral_code, qr_code_token, status, consent_at
  ) VALUES (
    auth.uid(), (SELECT id FROM public.clients WHERE lower(email) = v_email LIMIT 1),
    public.new_club_number(), coalesce(nullif(v_name, ''), split_part(v_email, '@', 1)), v_email,
    'community', 100, 'MBC-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)),
    gen_random_uuid()::text, 'active', now()
  );
END $$;

-- ---------- 3. Event booking ----------
-- Returns: booked | not_member | suspended | closed | full
CREATE OR REPLACE FUNCTION public.club_book_event(p_event_id UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m public.business_club_members;
  e public.club_events;
BEGIN
  SELECT * INTO m FROM public.business_club_members WHERE user_id = auth.uid() ORDER BY created_at LIMIT 1;
  IF m.id IS NULL THEN RETURN 'not_member'; END IF;
  IF m.status <> 'active' THEN RETURN 'suspended'; END IF;

  SELECT * INTO e FROM public.club_events WHERE id = p_event_id FOR UPDATE; -- one booking at a time per event
  IF e.id IS NULL OR e.status NOT IN ('upcoming', 'ongoing')
     OR (e.status = 'upcoming' AND e.event_date < now())
     OR (e.registration_deadline IS NOT NULL AND e.registration_deadline < now()) THEN
    RETURN 'closed';
  END IF;

  IF e.max_attendees IS NOT NULL AND (
    SELECT count(*) FROM public.club_event_registrations
    WHERE event_id = e.id AND status <> 'cancelled' AND member_id IS DISTINCT FROM m.id
  ) >= e.max_attendees THEN
    RETURN 'full';
  END IF;

  INSERT INTO public.club_event_registrations (event_id, member_id, user_id, status)
  VALUES (e.id, m.id, auth.uid(), 'registered')
  ON CONFLICT (event_id, member_id) DO UPDATE SET status = 'registered';
  RETURN 'booked';
END $$;

CREATE OR REPLACE FUNCTION public.club_cancel_booking(p_event_id UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.club_event_registrations r
  USING public.business_club_members m
  WHERE r.event_id = p_event_id AND r.member_id = m.id AND m.user_id = auth.uid() AND r.status = 'registered';
$$;

REVOKE ALL ON FUNCTION public.new_club_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.club_join(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.club_claim_membership(), public.club_join_me(),
  public.club_book_event(UUID), public.club_cancel_booking(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.club_claim_membership(), public.club_join_me(),
  public.club_book_event(UUID), public.club_cancel_booking(UUID) TO authenticated;

-- ---------- 4a. Access rules for the club tables ----------
DO $$
DECLARE p RECORD;
BEGIN
  FOR p IN SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN
      ('business_club_members', 'club_announcements', 'club_events', 'club_event_registrations')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

ALTER TABLE public.business_club_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_event_registrations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff manage members" ON public.business_club_members
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "Member reads own record" ON public.business_club_members
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY "Everyone reads published posts" ON public.club_announcements
  FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY "Club editors manage posts" ON public.club_announcements
  FOR ALL TO authenticated USING (public.is_club_editor()) WITH CHECK (public.is_club_editor());

CREATE POLICY "Everyone reads events" ON public.club_events
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Club editors manage events" ON public.club_events
  FOR ALL TO authenticated USING (public.is_club_editor()) WITH CHECK (public.is_club_editor());

CREATE POLICY "Staff manage bookings" ON public.club_event_registrations
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "Member reads own bookings" ON public.club_event_registrations
  FOR SELECT TO authenticated USING (
    member_id IN (SELECT id FROM public.business_club_members WHERE user_id = auth.uid())
  );

GRANT SELECT ON public.club_announcements TO anon;
-- Visitors never receive the online meeting link
REVOKE SELECT ON public.club_events FROM anon;
GRANT SELECT (id, title, title_ar, description, description_ar, event_type, speaker_name, event_date,
  location, max_attendees, is_free, registration_deadline, status) ON public.club_events TO anon;

-- ---------- 4b. Public club members cannot see company data ----------
-- An extra rule on every protected table. It changes nothing for staff or clients.
DO $$
DECLARE t RECORD;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND rowsecurity
      AND tablename NOT IN ('business_club_members', 'club_announcements', 'club_events',
        'club_event_registrations', 'profiles', 'departments', 'custom_services')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS club_only_blocked ON public.%I', t.tablename);
    EXECUTE format(
      'CREATE POLICY club_only_blocked ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
         USING (NOT public.is_club_only()) WITH CHECK (NOT public.is_club_only())', t.tablename);
  END LOOP;
END $$;

DROP POLICY IF EXISTS club_only_own_profile ON public.profiles;
CREATE POLICY club_only_own_profile ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (id = auth.uid() OR NOT public.is_club_only());

DO $$
BEGIN
  DROP POLICY IF EXISTS club_only_blocked ON storage.objects;
  CREATE POLICY club_only_blocked ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
    USING (NOT public.is_club_only()) WITH CHECK (NOT public.is_club_only());
EXCEPTION WHEN others THEN
  RAISE WARNING 'storage rule not added: %', SQLERRM;
END $$;

COMMIT;

-- Result: tables that have NO protection at all (please send this list to your developer)
SELECT tablename AS unprotected_table FROM pg_tables
WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY 1;
