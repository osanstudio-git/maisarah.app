-- Create client records for company names that were typed in DSRs but never became clients,
-- then link those DSRs to the new client. Safe to re-run (skips names that already exist).
-- Run the preview (step 1) first, then steps 2 and 3.

-- 1) PREVIEW: company names in DSRs with no client link, and whether a client with that name already exists
SELECT
  trim(d.company_name)                            AS company_name,
  count(*)                                        AS dsr_rows,
  max(nullif(trim(d.cr_number), ''))              AS cr_number,
  bool_or(c.id IS NOT NULL)                       AS already_a_client
FROM public.dsr_entries d
LEFT JOIN public.clients c
  ON lower(trim(c.company_name)) = lower(trim(d.company_name))
WHERE d.client_id IS NULL
  AND coalesce(trim(d.company_name), '') <> ''
GROUP BY trim(d.company_name)
ORDER BY dsr_rows DESC;

-- 2) Create the missing clients (one per distinct name, exact name match ignoring case/spaces)
INSERT INTO public.clients (company_name, cr_number, source, monthly_billing)
SELECT DISTINCT ON (lower(trim(d.company_name)))
  trim(d.company_name),
  nullif(trim(d.cr_number), ''),
  'direct',
  0
FROM public.dsr_entries d
WHERE d.client_id IS NULL
  AND coalesce(trim(d.company_name), '') <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE lower(trim(c.company_name)) = lower(trim(d.company_name))
  )
ORDER BY lower(trim(d.company_name)), d.created_at;

-- 3) Link every unlinked DSR to its client (exact name match)
UPDATE public.dsr_entries d
SET client_id = c.id
FROM public.clients c
WHERE d.client_id IS NULL
  AND coalesce(trim(d.company_name), '') <> ''
  AND lower(trim(c.company_name)) = lower(trim(d.company_name));

-- 4) Check: DSRs still without a client (should be empty)
SELECT id, company_name FROM public.dsr_entries
WHERE client_id IS NULL AND coalesce(trim(company_name), '') <> '' LIMIT 50;
