-- Create client records for DSRs that were never linked to a client, then link them.
-- The CR NUMBER identifies a client: same CR = same client, different CR = different client,
-- even when the typed name is the same. Rows without a CR are matched by name.
-- Safe to re-run. Run the preview (step 1) first, then steps 2 to 4.

-- 1) PREVIEW: what will be linked or created
WITH d AS (
  SELECT trim(company_name) AS name,
         nullif(regexp_replace(coalesce(cr_number, ''), '\D', '', 'g'), '') AS cr
  FROM public.dsr_entries
  WHERE client_id IS NULL AND coalesce(trim(company_name), '') <> ''
)
SELECT d.cr AS cr_number, string_agg(DISTINCT d.name, ' | ') AS names_used, count(*) AS dsr_rows,
       bool_or(c.id IS NOT NULL) AS already_a_client
FROM d
LEFT JOIN public.clients c
  ON (d.cr IS NOT NULL AND regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = d.cr)
  OR (d.cr IS NULL AND lower(trim(c.company_name)) = lower(d.name))
GROUP BY d.cr, CASE WHEN d.cr IS NULL THEN lower(d.name) END
ORDER BY dsr_rows DESC;

-- 2) Create missing clients that HAVE a CR (one per CR)
INSERT INTO public.clients (company_name, cr_number, source, monthly_billing)
SELECT DISTINCT ON (cr) name, cr, 'direct', 0
FROM (
  SELECT trim(company_name) AS name,
         nullif(regexp_replace(coalesce(cr_number, ''), '\D', '', 'g'), '') AS cr,
         created_at
  FROM public.dsr_entries
  WHERE client_id IS NULL AND coalesce(trim(company_name), '') <> ''
) d
WHERE cr IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.clients c
    WHERE regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = d.cr
  )
ORDER BY cr, created_at;

-- 3) Create missing clients WITHOUT a CR (one per name)
INSERT INTO public.clients (company_name, source, monthly_billing)
SELECT DISTINCT ON (lower(trim(d.company_name))) trim(d.company_name), 'direct', 0
FROM public.dsr_entries d
WHERE d.client_id IS NULL
  AND coalesce(trim(d.company_name), '') <> ''
  AND regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') = ''
  AND NOT EXISTS (
    SELECT 1 FROM public.clients c WHERE lower(trim(c.company_name)) = lower(trim(d.company_name))
  )
ORDER BY lower(trim(d.company_name)), d.created_at;

-- 4) Link: by CR first, then by name only for rows that have no CR
UPDATE public.dsr_entries d
SET client_id = c.id
FROM public.clients c
WHERE d.client_id IS NULL
  AND regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') <> ''
  AND regexp_replace(coalesce(c.cr_number, ''), '\D', '', 'g') = regexp_replace(d.cr_number, '\D', '', 'g');

UPDATE public.dsr_entries d
SET client_id = c.id
FROM public.clients c
WHERE d.client_id IS NULL
  AND regexp_replace(coalesce(d.cr_number, ''), '\D', '', 'g') = ''
  AND coalesce(trim(d.company_name), '') <> ''
  AND lower(trim(c.company_name)) = lower(trim(d.company_name));

-- 5) Check: DSRs still without a client (should be empty)
SELECT * FROM public.dsr_entries
WHERE client_id IS NULL AND coalesce(trim(company_name), '') <> '' LIMIT 50;
