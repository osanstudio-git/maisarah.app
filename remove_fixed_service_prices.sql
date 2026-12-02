-- ============================================================================
-- Migration: Remove Fixed Service Prices from Service Catalog Tables
-- All services are priced individually per client based on scope and timeline.
-- ============================================================================

DO $$
BEGIN
    -- 1. Drop base_price column from public.service_catalog (if table/column exists)
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'service_catalog' AND column_name = 'base_price'
    ) THEN
        ALTER TABLE public.service_catalog DROP COLUMN base_price;
    END IF;

    -- 2. Drop starting_price_omr column from public.services_catalog (if table/column exists)
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'services_catalog' AND column_name = 'starting_price_omr'
    ) THEN
        ALTER TABLE public.services_catalog DROP COLUMN starting_price_omr;
    END IF;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

SELECT 'SUCCESS: Fixed service price columns removed from catalog tables!' AS status;
