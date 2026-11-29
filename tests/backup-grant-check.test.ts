import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createdTables, hasGrant, hasPolicy, checkMigrations } from '../scripts/ci/backup-grant-check.mjs';

const GRANTED = `
CREATE TABLE public.widgets (id int);
GRANT SELECT ON TABLE public.widgets TO backup_reader;
CREATE POLICY "backup_reader read" ON public.widgets FOR SELECT TO backup_reader USING (true);
`;

describe('reading the migration text', () => {
  it('lists the tables a migration creates', () => {
    expect(createdTables('CREATE TABLE IF NOT EXISTS public.Widgets (id int); create table gadgets (x int);'))
      .toEqual(['widgets', 'gadgets']);
  });
  it('recognises the grant and the policy for a table', () => {
    expect(hasGrant(GRANTED, 'widgets')).toBe(true);
    expect(hasPolicy(GRANTED, 'widgets')).toBe(true);
  });
  it('a grant on another table does not count', () => {
    expect(hasGrant('GRANT SELECT ON public.other TO backup_reader;', 'widgets')).toBe(false);
  });
  it('a grant on all tables in public counts', () => {
    expect(hasGrant('GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;', 'widgets')).toBe(true);
  });
});

describe('the check', () => {
  it('passes a new table that has the grant and the policy', () => {
    expect(checkMigrations([{ name: 'm1.sql', sql: GRANTED }])).toEqual({ ok: true, problems: [] });
  });
  it('fails a new table that has neither, and names it', () => {
    const r = checkMigrations([{ name: 'm2.sql', sql: 'CREATE TABLE public.gizmos (id int);' }]);
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toContain('gizmos has no GRANT');
    expect(r.problems.join('\n')).toContain('gizmos has no "backup_reader read" policy');
  });
  it('an excluded table is not checked', () => {
    expect(checkMigrations([{ name: 'm3.sql', sql: 'CREATE TABLE public.admin_sessions (id int);' }], ['public.admin_sessions']).ok).toBe(true);
  });
  it('a migration that only grants on an existing table creates nothing to check', () => {
    const sql = fs.readFileSync(new URL('../supabase/migrations/20261129160000_backup_reader_alert_state.sql', import.meta.url), 'utf8');
    expect(checkMigrations([{ name: '20261129160000', sql }]).ok).toBe(true);
  });
});
import { EXCLUDED_TABLES } from '../scripts/ci/backup-grant-check.mjs';
import { changedMigrationFiles } from '../scripts/ci/backup-grant-run.mjs';

describe('the excluded list and the file list', () => {
  it('is the four security and usage tables, as in the backup script', () => {
    expect([...EXCLUDED_TABLES].sort()).toEqual(['admin_sessions', 'ai_model_usage', 'login_attempts', 'usd_inr_rate']);
  });
  it('lists only the .sql migration files from the diff against the base', () => {
    const fakeGit: any = () => 'supabase/migrations/20261129160000_a.sql\n\nsupabase/migrations/readme.txt\n';
    expect(changedMigrationFiles('origin/main', fakeGit)).toEqual(['supabase/migrations/20261129160000_a.sql']);
  });
});
