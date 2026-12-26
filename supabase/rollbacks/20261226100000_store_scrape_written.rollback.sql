-- Rollback for 20261226100000_store_scrape_written.sql. Without the table, scrape-now.mjs logs a warning and uses the
-- approved baseline, which is the behaviour before this change.
DROP TABLE IF EXISTS public.store_scrape_written;
