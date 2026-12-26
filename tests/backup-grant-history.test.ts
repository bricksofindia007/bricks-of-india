// C-N66: every public table created after the blanket backup_reader grant has its own grant, or is on the exclusion list.
// Runs over the whole migration history, so a new table with neither fails the test (and the pull request's checks).
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import {
  uncoveredTables,
  hasDirectGrant,
  EXCLUDED_TABLES,
  BLANKET_GRANT_MIGRATION,
} from '../scripts/ci/backup-grant-check.mjs';

const DIR = 'supabase/migrations';
const history = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(`${DIR}/${name}`, 'utf8') }));

describe('the real migration history', () => {
  it('every table created after the blanket grant has a direct grant to backup_reader or is excluded', () => {
    expect(uncoveredTables(history, EXCLUDED_TABLES, BLANKET_GRANT_MIGRATION)).toEqual([]);
  });

  it('the four account tables are granted directly by the account migration', () => {
    for (const t of ['accounts', 'saved_sets', 'saved_figures', 'visit_daily']) {
      expect(hasDirectGrant(history.map((f) => f.sql).join('\n'), t)).toBe(true);
    }
  });
});

describe('uncoveredTables: a new table needs its own grant or an exclusion', () => {
  const blanket = { name: '20261003120000_backup_reader_role.sql', sql: 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;' };

  it('a table created after the blanket grant with no grant is named, with its file', () => {
    const files = [blanket, { name: '20261220000000_new_thing.sql', sql: 'CREATE TABLE public.new_thing (id int);' }];
    expect(uncoveredTables(files, [], BLANKET_GRANT_MIGRATION)).toEqual([{ table: 'new_thing', file: '20261220000000_new_thing.sql' }]);
  });

  it('a blanket grant alone does not cover a table created after it', () => {
    const files = [blanket, { name: '20261220000000_new_thing.sql', sql: 'CREATE TABLE public.new_thing (id int);' }];
    expect(uncoveredTables(files, [], BLANKET_GRANT_MIGRATION)).toHaveLength(1);
  });

  it('a direct grant in a later migration covers it', () => {
    const files = [
      blanket,
      { name: '20261220000000_new_thing.sql', sql: 'CREATE TABLE public.new_thing (id int);' },
      { name: '20261221000000_grant.sql', sql: 'GRANT SELECT ON TABLE public.new_thing TO backup_reader;' },
    ];
    expect(uncoveredTables(files, [], BLANKET_GRANT_MIGRATION)).toEqual([]);
  });

  it('an excluded table is not named', () => {
    const files = [blanket, { name: '20261220000000_new_thing.sql', sql: 'CREATE TABLE public.sign_in_codes (id int);' }];
    expect(uncoveredTables(files, ['sign_in_codes'], BLANKET_GRANT_MIGRATION)).toEqual([]);
  });

  it('tables created before the blanket grant are not checked', () => {
    const files = [{ name: '20260927140000_baseline.sql', sql: 'CREATE TABLE public.old_thing (id int);' }, blanket];
    expect(uncoveredTables(files, [], BLANKET_GRANT_MIGRATION)).toEqual([]);
  });

  it('a grant on another table does not count', () => {
    const files = [
      blanket,
      { name: '20261220000000_new_thing.sql', sql: 'CREATE TABLE public.new_thing (id int);' },
      { name: '20261221000000_grant.sql', sql: 'GRANT SELECT ON TABLE public.other_thing TO backup_reader;' },
    ];
    expect(uncoveredTables(files, [], BLANKET_GRANT_MIGRATION)).toEqual([{ table: 'new_thing', file: '20261220000000_new_thing.sql' }]);
  });
});
