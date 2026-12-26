-- Pre-write stop: the feed counts of the last run that WROTE, per guarded store. Written only by scrape-now.mjs after a
-- successful upsert (service role). The share rule compares the next run with these counts instead of the approved
-- baseline, so a slow change that was approved by the last written run is not held forever, and a slow slide is still
-- stopped by the fixed floor (half of the approved available count). No row means the approved baseline is used.
-- Holds are never recorded: a held run writes nothing, so the record stays at the last written state.
-- Rollback: supabase/rollbacks/20261226100000_store_scrape_written.rollback.sql
-- NOT APPLIED. Apply only after the owner's approval.

CREATE TABLE IF NOT EXISTS public.store_scrape_written (
  store_id text PRIMARY KEY,
  products integer NOT NULL CHECK (products >= 0),
  available_products integer NOT NULL CHECK (available_products >= 0),
  written_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_scrape_written ENABLE ROW LEVEL SECURITY;

-- Scraper only (service_role bypasses RLS). No public or signed-in read: the counts are internal.
REVOKE ALL ON TABLE public.store_scrape_written FROM anon, authenticated;
