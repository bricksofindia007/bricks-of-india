-- boi:issue 272
-- Backup read grant for the account tables: the backup login can read public.accounts, public.saved_sets,
-- public.saved_figures and public.visit_daily (C-N66). The blanket grant of 20261003120000 reached only the tables that
-- existed then, so these need their own grant and, where row-level security is on, the "backup_reader read" policy.
-- Guarded: does nothing if the role is missing, and creates a policy only if the table has none.
-- Applied only after a staging rehearsal, through the migration job.
-- Rollback: supabase/rollbacks/20261219120000_backup_reader_account_tables.rollback.sql

DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.accounts TO backup_reader;
  GRANT SELECT ON TABLE public.saved_sets TO backup_reader;
  GRANT SELECT ON TABLE public.saved_figures TO backup_reader;
  GRANT SELECT ON TABLE public.visit_daily TO backup_reader;

  FOR t IN SELECT unnest(ARRAY['accounts', 'saved_sets', 'saved_figures', 'visit_daily']) LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = t AND rowsecurity)
       AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'backup_reader read') THEN
      EXECUTE format('CREATE POLICY "backup_reader read" ON public.%I FOR SELECT TO backup_reader USING (true)', t);
    END IF;
  END LOOP;
END $$;
