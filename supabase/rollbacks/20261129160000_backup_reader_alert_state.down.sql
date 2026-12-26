-- Rollback for 20261129160000_backup_reader_alert_state: takes back the backup login's read of alert_state.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    DROP POLICY IF EXISTS "backup_reader read" ON public.alert_state;
    REVOKE SELECT ON TABLE public.alert_state FROM backup_reader;
  END IF;
END $$;
