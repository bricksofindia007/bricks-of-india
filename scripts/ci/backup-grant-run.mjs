// CI entry point for the backup grant check. Reads the migration files this pull request adds or changes and fails
// when a table created there lacks the backup_reader grant and policy (unless it is excluded).
// Usage: node scripts/ci/backup-grant-run.mjs <base-ref>

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { checkMigrations, EXCLUDED_TABLES } from './backup-grant-check.mjs';

export function changedMigrationFiles(base, git = execFileSync) {
  const out = git('git', ['diff', '--name-only', '--diff-filter=AM', `${base}...HEAD`, '--', 'supabase/migrations'], { encoding: 'utf8' });
  return out.split('\n').map(s => s.trim()).filter(s => s.endsWith('.sql'));
}

function main() {
  const base = process.argv[2];
  if (!base) {
    console.error('usage: backup-grant-run.mjs <base-ref>');
    process.exit(2);
  }
  const names = changedMigrationFiles(base);
  const files = names.map(name => ({ name, sql: fs.readFileSync(name, 'utf8') }));
  const result = checkMigrations(files, EXCLUDED_TABLES);
  console.log(`[backup-grant] ${files.length} migration file(s) checked; excluded: ${EXCLUDED_TABLES.join(', ')}`);
  if (!result.ok) {
    for (const p of result.problems) console.error(`::error::${p}`);
    process.exit(1);
  }
  console.log('[backup-grant] OK: every new table has the grant and the policy, or is excluded.');
}

if (process.argv[1] && process.argv[1].endsWith('backup-grant-run.mjs')) main();