-- STEP 2 of 2: APPLY. Run only after checking the preview from step 1.
-- Run the whole file at once. It is all-or-nothing and safe to run again.

BEGIN;

-- Columns the app uses (nothing happens if they already exist)
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS b2b_partner_id TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS b2b_partner_name TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS partner_contact TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS partner_role TEXT;

-- Backups of the rows about to change (first run only is kept)
CREATE TABLE IF NOT EXISTS public.backup_dsr_before_partner_tag AS
  SELECT d.* FROM public.dsr_entries d
  JOIN public.partner_name_fix f ON f.typed_name = lower(trim(d.company_name));
CREATE TABLE IF NOT EXISTS public.backup_clients_before_partner_tag AS
  SELECT c.* FROM public.clients c
  JOIN public.partner_name_fix f ON f.typed_name = lower(trim(c.company_name));
ALTER TABLE public.backup_dsr_before_partner_tag ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_clients_before_partner_tag ENABLE ROW LEVEL SECURITY;

-- Add the two partners only if they are not registered yet
INSERT INTO public.b2b_partners (name, partner_type, contact_person, phone)
SELECT 'OSBIC', 'company', '', ''
WHERE NOT EXISTS (SELECT 1 FROM public.b2b_partners WHERE lower(name) LIKE 'osbic%');

INSERT INTO public.b2b_partners (name, partner_type, contact_person, phone)
SELECT 'ASAS Service Center', 'company', '', ''
WHERE NOT EXISTS (SELECT 1 FROM public.b2b_partners WHERE lower(name) LIKE 'asas%');

-- Put the partner and "given by" on the old DSR entries.
-- Company name, CR and amounts are not touched.
UPDATE public.dsr_entries d
SET b2b_partner_id   = p.id,
    b2b_partner_name = p.name,
    partner_contact  = COALESCE(f.given_by, d.partner_contact)
FROM public.partner_name_fix f
CROSS JOIN LATERAL (
  SELECT id, name FROM public.b2b_partners
  WHERE lower(name) LIKE f.partner || '%'
  ORDER BY created_at LIMIT 1
) p
WHERE f.typed_name = lower(trim(d.company_name))
  AND COALESCE(d.b2b_partner_name, '') = '';

-- Client records that were created under these names: the CR belongs to the real
-- company, so rename them to "Partner - CR 1234567" and link them to the partner.
UPDATE public.clients c
SET company_name     = p.name || ' - CR ' || trim(c.cr_number),
    b2b_partner_id   = p.id,
    b2b_partner_name = p.name,
    partner_role     = 'b2b'
FROM public.partner_name_fix f
CROSS JOIN LATERAL (
  SELECT id, name FROM public.b2b_partners
  WHERE lower(name) LIKE f.partner || '%'
  ORDER BY created_at LIMIT 1
) p
WHERE f.typed_name = lower(trim(c.company_name))
  AND trim(COALESCE(c.cr_number, '')) ~ '^[0-9]{7}$';

COMMIT;

-- Result: entries now listed under each partner
SELECT b2b_partner_name, count(*) AS entries
FROM public.dsr_entries
WHERE COALESCE(b2b_partner_name, '') <> ''
GROUP BY b2b_partner_name
ORDER BY b2b_partner_name;
