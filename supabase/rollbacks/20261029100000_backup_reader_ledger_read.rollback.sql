-- Rollback for 20261029100000_backup_reader_ledger_read.sql (issue 877). Removes the read access the migration added,
-- and removes the migration's ledger row so the migration can be applied again (order 1994 item 1; the same ledger-row
-- delete as scripts/ci/data-fix-rollback.mjs step 5, for migrations: supabase_migrations.schema_migrations, keyed by version).
-- Only with Chat's OK. Run in one transaction.
begin;

revoke select on supabase_migrations.schema_migrations, supabase_migrations.data_fix_log from backup_reader;
revoke usage on schema supabase_migrations from backup_reader;

-- Remove the ledger row (db-migrate inserts it as version = the 14-digit prefix of the file name).
delete from supabase_migrations.schema_migrations where version = '20261029100000';

commit;
