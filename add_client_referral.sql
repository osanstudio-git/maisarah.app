-- Clients referred by an existing client or by a person (not a B2B partner).
-- A partner referral keeps using b2b_partner_id / b2b_partner_name with partner_role = 'referral'.
-- Safe to re-run.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS partner_role TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS referred_by_name TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS referred_by_phone TEXT;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS referred_by_client_id TEXT;

NOTIFY pgrst, 'reload schema';

SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'clients'
  AND column_name IN ('partner_role', 'referred_by_name', 'referred_by_phone', 'referred_by_client_id');
