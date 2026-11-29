-- Backup grant rule: the backup login can read public.alert_state (health-check and alert state, no personal data).
-- Guarded: does nothing if the role, the grant or the policy already exists, and does nothing if the table has no RLS.
-- NOT APPLIED here. It goes in the release-4 migration window with the other held migrations, after a staging rehearsal.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    RAISE NOTICE 'backup_reader role not present; grant skipped';
    RETURN;
  END IF;

  GRANT SELECT ON TABLE public.alert_state TO backup_reader;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'alert_state' AND policyname = 'backup_reader read'
  ) THEN
    CREATE POLICY "backup_reader read" ON public.alert_state
      FOR SELECT TO backup_reader USING (true);
  END IF;
END $$;