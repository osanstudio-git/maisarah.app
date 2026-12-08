-- How a client came from a B2B partner:
--   'b2b'      = the partner gave the client and the work
--   'referral' = the partner only passed on the contact; it is our own client
-- Empty means 'b2b' for clients that already have a partner. Safe to re-run.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS partner_role TEXT;
