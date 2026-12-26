-- Rollback for 20261219120000_backup_reader_account_tables.sql (C-N66).
-- Removes the policy the migration created and the grant it gave. Run on the database where the migration was applied.
DROP POLICY IF EXISTS "backup_reader read" ON public.accounts;
DROP POLICY IF EXISTS "backup_reader read" ON public.saved_sets;
DROP POLICY IF EXISTS "backup_reader read" ON public.saved_figures;
DROP POLICY IF EXISTS "backup_reader read" ON public.visit_daily;
REVOKE SELECT ON TABLE public.accounts FROM backup_reader;
REVOKE SELECT ON TABLE public.saved_sets FROM backup_reader;
REVOKE SELECT ON TABLE public.saved_figures FROM backup_reader;
REVOKE SELECT ON TABLE public.visit_daily FROM backup_reader;
