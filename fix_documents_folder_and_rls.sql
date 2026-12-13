-- =========================================================================
-- Idempotent SQL fix for Company Document Folders, Storage Bucket (`documents`),
-- and RLS permissions so all authenticated staff can see company folders
-- and upload/download company documents inside `DocumentVault`.
-- Run this in Supabase Dashboard -> SQL Editor.
-- =========================================================================

-- 1. Ensure company/job document metadata columns exist
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS common_documents JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT FALSE;
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS job_documents JSONB DEFAULT '[]'::jsonb;

-- 2. Ensure `documents` Storage bucket exists
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', false)
ON CONFLICT (id) DO NOTHING;

-- 3. Storage Policies for `documents` bucket (folders under `companies/<client_id>/...` and `jobs/<job_id>/...`)
DROP POLICY IF EXISTS "Public Documents Access" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Upload to Documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Update Documents" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Delete from Documents" ON storage.objects;

CREATE POLICY "Public Documents Access" ON storage.objects
FOR SELECT
USING (bucket_id = 'documents');

CREATE POLICY "Authenticated Upload to Documents" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'documents');

CREATE POLICY "Authenticated Update Documents" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'documents')
WITH CHECK (bucket_id = 'documents');

CREATE POLICY "Authenticated Delete from Documents" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'documents');

-- 4. Ensure all authenticated staff roles can read company folders (`clients`) and upload docs (`common_documents`)
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can view clients" ON public.clients;
CREATE POLICY "Staff can view clients"
ON public.clients FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role::text IN ('employee', 'department_head', 'accountant', 'manager', 'crm', 'sales', 'b2b_coordinator', 'hr')
  )
  OR id = auth.uid()
  OR portal_user_id = auth.uid()
);
