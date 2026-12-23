-- Rollback for 20261222120000_set_launches.sql.
-- Removes the policy and grant the backup login has, then the table. Run on the database where the migration was applied.
DROP POLICY IF EXISTS "backup_reader read" ON public.set_launches;
REVOKE SELECT ON TABLE public.set_launches FROM backup_reader;
DROP TABLE IF EXISTS public.set_launches;
