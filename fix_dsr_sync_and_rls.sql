-- =========================================================================
-- Idempotent fix for public.dsr_entries columns & RLS so auto-created DSRs
-- from Employees, Department Heads, Managers, and Accountants always persist.
-- Run this in Supabase Dashboard -> SQL Editor.
-- =========================================================================

ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS receipt_id UUID;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS invoice_id UUID;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS service_id UUID REFERENCES public.services(id) ON DELETE SET NULL;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS department_id TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS employee_name TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS company_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS service_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS cr_number TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS amount NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS gov_fee NUMERIC DEFAULT 0;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS profit NUMERIC DEFAULT 0;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS payment_method TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Paid';
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS payment_date DATE;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS invoice_number TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS receipt_number TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS payment_reference TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS accountant_note TEXT;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS verified_by_accountant BOOLEAN DEFAULT FALSE;
ALTER TABLE public.dsr_entries ADD COLUMN IF NOT EXISTS invoice_issued BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_dsr_entries_employee_id ON public.dsr_entries(employee_id);
CREATE INDEX IF NOT EXISTS idx_dsr_entries_client_id ON public.dsr_entries(client_id);
CREATE INDEX IF NOT EXISTS idx_dsr_entries_service_id ON public.dsr_entries(service_id);
CREATE INDEX IF NOT EXISTS idx_dsr_entries_date ON public.dsr_entries(date);

ALTER TABLE public.dsr_entries ENABLE ROW LEVEL SECURITY;

-- Replace restrictive DSR policies so employees can also log/auto-create DSR rows
DROP POLICY IF EXISTS "Staff can manage DSR entries" ON public.dsr_entries;
DROP POLICY IF EXISTS "Allow staff read access" ON public.dsr_entries;
DROP POLICY IF EXISTS "Allow staff write access" ON public.dsr_entries;
DROP POLICY IF EXISTS "Authenticated staff read dsr_entries" ON public.dsr_entries;
DROP POLICY IF EXISTS "Authenticated staff insert dsr_entries" ON public.dsr_entries;
DROP POLICY IF EXISTS "Authenticated staff update dsr_entries" ON public.dsr_entries;
DROP POLICY IF EXISTS "Privileged staff delete dsr_entries" ON public.dsr_entries;

CREATE POLICY "Authenticated staff read dsr_entries"
ON public.dsr_entries FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN ('accountant', 'manager', 'department_head', 'employee', 'hr', 'crm', 'sales', 'b2b_coordinator')
  )
);

CREATE POLICY "Authenticated staff insert dsr_entries"
ON public.dsr_entries FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        p.role::text IN ('accountant', 'manager', 'department_head')
        OR (p.role::text = 'employee' AND (employee_id IS NULL OR employee_id = auth.uid()))
      )
  )
);

CREATE POLICY "Authenticated staff update dsr_entries"
ON public.dsr_entries FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        p.role::text IN ('accountant', 'manager', 'department_head')
        OR (p.role::text = 'employee' AND (employee_id IS NULL OR employee_id = auth.uid()) AND COALESCE(verified_by_accountant, FALSE) = FALSE)
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        p.role::text IN ('accountant', 'manager', 'department_head')
        OR (p.role::text = 'employee' AND (employee_id IS NULL OR employee_id = auth.uid()))
      )
  )
);

CREATE POLICY "Privileged staff delete dsr_entries"
ON public.dsr_entries FOR DELETE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        p.role::text IN ('accountant', 'manager')
        OR (p.role::text IN ('employee', 'department_head') AND (employee_id = auth.uid()) AND COALESCE(verified_by_accountant, FALSE) = FALSE)
      )
  )
);

-- Clean up any legacy client-side seed rows if they were previously inserted
DELETE FROM public.dsr_entries WHERE id::text LIKE 'dsr-%';

-- Track external Tally invoice status (Created / Not Created) on works/services
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS invoice_issued BOOLEAN DEFAULT FALSE;
