-- STEP 1 of 2: PREVIEW. No DSR or client data is changed.
-- It saves the list of old names (in a helper table) and shows what step 2 would do.
-- To correct something, edit the list below and run this file again.

CREATE TABLE IF NOT EXISTS public.partner_name_fix (
  typed_name TEXT PRIMARY KEY,   -- as typed in the old DSR, lower case
  partner    TEXT NOT NULL,      -- 'osbic' or 'asas'
  given_by   TEXT                -- person at the partner
);
ALTER TABLE public.partner_name_fix ENABLE ROW LEVEL SECURITY;
TRUNCATE public.partner_name_fix;

INSERT INTO public.partner_name_fix (typed_name, partner, given_by) VALUES
  ('osbic',                     'osbic', NULL),
  ('osbic- ayoob',              'osbic', 'Ayoob'),
  ('osbic sauved',              'osbic', 'Sauved'),
  ('mathir(osbic)',             'osbic', 'Mathir'),
  ('osbic al araimi boulevard', 'osbic', NULL),
  ('asas service',              'asas',  NULL),
  ('asas service safa',         'asas',  'Safa'),
  ('asas service (safa)',       'asas',  'Safa'),
  ('asas (azhraa)',             'asas',  'Azhraa'),
  ('shaimaa asas',              'asas',  'Shaimaa');

-- Expected from your export: 19 entries in total (OSBIC 10, ASAS 9)
SELECT f.partner,
       d.company_name                               AS typed_in_dsr,
       f.given_by,
       count(*)                                     AS entries,
       string_agg(DISTINCT d.cr_number, ', ')       AS cr_numbers
FROM public.dsr_entries d
JOIN public.partner_name_fix f ON f.typed_name = lower(trim(d.company_name))
GROUP BY f.partner, d.company_name, f.given_by
ORDER BY f.partner, lower(d.company_name);
