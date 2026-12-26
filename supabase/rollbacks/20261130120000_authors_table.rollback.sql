-- Rollback for 20261130120000_authors_table.sql (PR 1055). Drops the authors table and its policies.
-- Only run if no author rows are kept: the table holds the one seeded owner row and no site code reads it yet.
DROP POLICY IF EXISTS "backup_reader read" ON public.authors;
DROP POLICY IF EXISTS "published authors read" ON public.authors;
DROP TABLE IF EXISTS public.authors;
