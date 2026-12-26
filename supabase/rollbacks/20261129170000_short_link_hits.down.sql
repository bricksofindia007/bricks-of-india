-- Rollback for 20261129170000_short_link_hits: removes the counter function and table (the counts are lost).
REVOKE ALL ON FUNCTION public.short_link_hit(text, date) FROM service_role;
DROP FUNCTION IF EXISTS public.short_link_hit(text, date);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    DROP POLICY IF EXISTS "backup_reader read" ON public.short_link_hits;
  END IF;
END $$;
DROP TABLE IF EXISTS public.short_link_hits;
