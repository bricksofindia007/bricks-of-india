import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { lintFile } from '../scripts/ci/db-migrate.mjs';

// The database job refuses a file that breaks its own rules, but only when it is started. This runs the same check on every
// pull request. Files up to this version are applied already and stay as they are.
const FROM_VERSION = 20261225000000;
const DIR = 'supabase/migrations';

describe('new database files pass the check of the database job', () => {
  const names = fs.readdirSync(DIR).filter((n) => n.endsWith('.sql') && Number(n.slice(0, 14)) >= FROM_VERSION);
  it('finds the files it has to look at', () => {
    expect(names.length).toBeGreaterThan(0);
  });
  it.each(names)('%s', (name) => {
    expect(lintFile('migration', name, fs.readFileSync(path.join(DIR, name), 'utf8'))).toEqual([]);
  });
  it('a file without its number is refused', () => {
    expect(lintFile('migration', '20270101000000_x.sql', 'select 1;')).toHaveLength(1);
  });
});
