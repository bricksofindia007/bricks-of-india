// Database copies, dry run (order 51 item 6; order 44 C4; tracker D8, decision D-2026-12-15-03). Read only: removes nothing.
//
// Lists the in-database backup copies (the boi_backups schema, from its manifest) with their size, and plans the
// 30-day prune: a copy is a prune candidate when it is older than 30 days AND it is not one of the newest 2 copies of
// its source table. The newest 2 of each table are always kept, whatever their age. A copy with no readable date is
// kept, never pruned.
// Not checked here: whether a copy is still needed for a pending rollback. The owner checks that before any live prune.
//
// Reads only when run with --live AND DB_COPIES_READ=1 (Chat's word, after the restore drill and 22:30 IST). Otherwise it
// prints NOT READ and exits 0. The read goes through CI_READONLY_DB_URL in a read-only transaction.

import { spawnSync } from 'node:child_process';

export const KEEP_NEWEST = 2;
export const PRUNE_AFTER_DAYS = 30;

/**
 * Pure. rows: [{ backup_table, source_table, row_count, created_at, size_bytes }] (created_at ISO or null).
 * Returns { keep: [{ ...row, reason }], prune: [{ ...row, reason }], pruneBytes, keepBytes }.
 */
export function planCopies(rows, { nowMs = Date.now(), keepNewest = KEEP_NEWEST, pruneAfterDays = PRUNE_AFTER_DAYS } = {}) {
  const cutoff = nowMs - pruneAfterDays * 86400e3;
  const bySource = new Map();
  for (const r of rows) {
    if (!bySource.has(r.source_table)) bySource.set(r.source_table, []);
    bySource.get(r.source_table).push(r);
  }
  const keep = [];
  const prune = [];
  for (const list of bySource.values()) {
    // newest first; a copy with no readable date sorts last and is never pruned
    list.sort((a, b) => (Date.parse(b.created_at) || -Infinity) - (Date.parse(a.created_at) || -Infinity));
    list.forEach((r, i) => {
      const t = Date.parse(r.created_at);
      if (i < keepNewest) keep.push({ ...r, reason: `newest ${keepNewest} of its table` });
      else if (!Number.isFinite(t)) keep.push({ ...r, reason: 'no readable date: kept' });
      else if (t < cutoff) prune.push({ ...r, reason: `older than ${pruneAfterDays} days, not among the newest ${keepNewest}` });
      else keep.push({ ...r, reason: `under ${pruneAfterDays} days` });
    });
  }
  const sum = (xs) => xs.reduce((s, r) => s + (Number.isFinite(r.size_bytes) ? r.size_bytes : 0), 0);
  return { keep, prune, keepBytes: sum(keep), pruneBytes: sum(prune) };
}

/** Pure. The read-only query for the copies in the manifest, as JSON. */
export function copiesQuery() {
  return `begin read only; set local statement_timeout = '60s'; `
    + `select json_agg(t) from (select m.backup_table, m.source_table, m.row_count, m.created_at, `
    + `pg_total_relation_size(format('boi_backups.%I', m.backup_table)) as size_bytes from boi_backups.manifest m) t; commit;`;
}

/** Pure. Parses the JSON line the query returns; transaction words are ignored. */
export function parseCopies(text) {
  const line = String(text).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('[') || l.startsWith('null')).pop();
  if (!line) throw new Error('no copies JSON in the output');
  return (JSON.parse(line) ?? []).map((r) => ({ ...r, size_bytes: Number(r.size_bytes) }));
}

const mb = (b) => (b / 1048576).toFixed(1);

async function main() {
  const live = process.argv.includes('--live') && process.env.DB_COPIES_READ === '1';
  if (!live) {
    console.log('NOT READ: database copies. Run with --live and DB_COPIES_READ=1 after the restore drill and 22:30 IST with Chat\'s word. Nothing read or changed.');
    return;
  }
  const dbUrl = (process.env.CI_READONLY_DB_URL ?? '').trim();
  if (!dbUrl) throw new Error('CI_READONLY_DB_URL is not set');
  const q = spawnSync('psql', [dbUrl, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', copiesQuery()], { encoding: 'utf8', timeout: 120000 });
  if (q.error || q.status !== 0) throw new Error('copies could not be read (read-only role)');
  const plan = planCopies(parseCopies(q.stdout));
  console.log(`[db-copies] keep ${plan.keep.length} copies, ${mb(plan.keepBytes)} MB`);
  console.log(`[db-copies] prune candidates ${plan.prune.length}, ${mb(plan.pruneBytes)} MB`);
  for (const r of plan.prune) console.log(`  prune  ${r.backup_table}  (${r.source_table}, ${r.created_at}, ${mb(r.size_bytes)} MB)`);
  console.log('Nothing removed. The live prune waits for the owner (D-2026-12-15-03 and the restore drill).');
}

if (process.argv[1] && /db-copies-dry-run\.mjs$/.test(process.argv[1])) {
  main().catch((e) => { console.error(`db copies dry run failed: ${e.message}`); process.exitCode = 1; });
}
