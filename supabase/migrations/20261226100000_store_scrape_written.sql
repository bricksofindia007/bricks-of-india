-- boi:issue 1254
-- Per-store feed counts of the last successful scrape write. Written by the scraper only. Read by the scraper only.
-- Rollback: supabase/rollbacks/20261226100000_store_scrape_written.rollback.sql
-- NOT APPLIED: waits for the owner's approval.

CREATE TABLE IF NOT EXISTS public.store_scrape_written (
  store_id text PRIMARY KEY,
  products integer NOT NULL CHECK (products >= 0),
  available_products integer NOT NULL CHECK (available_products >= 0),
  written_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_scrape_written ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_scrape_written FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.store_scrape_written TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.store_scrape_written TO backup_reader;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'store_scrape_written' AND policyname = 'backup_reader read') THEN
    EXECUTE 'CREATE POLICY "backup_reader read" ON public.store_scrape_written FOR SELECT TO backup_reader USING (true)';
  END IF;
END $$;
