-- Backfill dsr_entries.department_id so department pages count every DSR.
-- Safe to re-run: only touches rows where department_id is empty.
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS department_id TEXT;

-- 1) From the linked service (most accurate)
UPDATE public.dsr_entries d
SET department_id = s.department_id
FROM public.services s
WHERE (d.department_id IS NULL OR d.department_id = '')
  AND d.service_id IS NOT NULL
  AND s.id = d.service_id
  AND s.department_id IS NOT NULL AND s.department_id <> '';

-- 2) From the employee's profile department
UPDATE public.dsr_entries d
SET department_id = p.department_id
FROM public.profiles p
WHERE (d.department_id IS NULL OR d.department_id = '')
  AND d.employee_id IS NOT NULL
  AND p.id = d.employee_id
  AND p.department_id IS NOT NULL AND p.department_id <> '';

-- 3) Check what is still blank (fill these from the DSR page / by service name)
SELECT *
FROM public.dsr_entries
WHERE department_id IS NULL OR department_id = ''
LIMIT 100;
