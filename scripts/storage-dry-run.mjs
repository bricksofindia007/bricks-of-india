// File storage, dry run (order 51 item 6; order 44 C3; tracker CF-22). Read only: deletes nothing and writes nothing.
//
// Lists the root of the three file buckets and puts each file in one group:
//   posted or discarded   its post row is terminal and past the cleanup's 72-hour guard (the weekly cleanup would take it)
//   posted, inside guard  its row is terminal but still inside the 72-hour guard
//   in use                a row names it and the row is not terminal
//   orphaned              no post row names it
//   set file              a root file named by a set number: the cleanup decides these from posted_sets, not here
// Superseded files are not classified: there is no rule for them in the database.
// The selection rules are the cleanup's own (scripts/lib/cleanup-selection.mjs), so this list and the cleanup agree.
//
// Reads only when run with --live AND STORAGE_DRY_RUN_READ=1 (Chat's word, after 22:30 IST). Otherwise it prints
// NOT READ lines and exits 0. The storage listing uses SUPABASE_SERVICE_ROLE_KEY (list only); the rows are read
// through CI_READONLY_DB_URL in a read-only transaction.

import { spawnSync } from 'node:child_process';
import { rowPaths, isTerminal, passesAgeGuard, extractSetNum } from './lib/cleanup-selection.mjs';

export const BUCKETS = Object.freeze(['social-assets', 'video-master-assets', 'quiet-panic-assets']);
export const AGE_GUARD_HOURS = 72;
export const GROUPS = Object.freeze(['posted or discarded', 'posted, inside guard', 'in use', 'orphaned', 'set file']);

/**
 * Pure. Classifies the root files of one bucket.
 * files: [{ name, size }] (size may be null when the listing does not give it)
 * rows:  post rows from video_posts and quiet_panic_posts (the same columns the cleanup reads)
 * Returns { groups: { [group]: { count, bytes, names: [...] } } } with names kept to the first 20 per group.
 */
export function classifyFiles(files, rows, bucket, nowMs = Date.now()) {
  const cutoffIso = new Date(nowMs - AGE_GUARD_HOURS * 3600e3).toISOString();
  const state = new Map(); // path -> 'terminal' | 'inuse' | 'guard'
  for (const r of rows) {
    for (const p of rowPaths(r, bucket)) {
      const cur = state.get(p);
      let next;
      if (!isTerminal(r.status)) next = 'inuse';
      else if (passesAgeGuard(r, cutoffIso)) next = 'terminal';
      else next = 'guard';
      // a path named by any row that is in use stays in use
      if (cur === 'inuse' || next === 'inuse') state.set(p, 'inuse');
      else if (cur === 'terminal' || next === 'terminal') state.set(p, 'terminal');
      else state.set(p, 'guard');
    }
  }
  const groups = Object.fromEntries(GROUPS.map((g) => [g, { count: 0, bytes: 0, names: [] }]));
  let sizeNotRead = 0;
  const add = (g, f) => {
    const e = groups[g];
    e.count += 1;
    if (Number.isFinite(f.size)) e.bytes += f.size; else sizeNotRead += 1;
    if (e.names.length < 20) e.names.push(f.name);
  };
  for (const f of files) {
    if (bucket === 'social-assets' && extractSetNum(f.name) !== null) { add('set file', f); continue; }
    const s = state.get(f.name);
    if (s === 'terminal') add('posted or discarded', f);
    else if (s === 'guard') add('posted, inside guard', f);
    else if (s === 'inuse') add('in use', f);
    else add('orphaned', f);
  }
  return { groups, sizeNotRead };
}

/** Pure. The read-only query for the post rows (as JSON). */
export function rowsQuery() {
  const cols = 'id, status, posted_at, created_at, approved_at, ig_posted_at, yt_posted_at, storage_url, qc_frame_urls';
  return `begin read only; set local statement_timeout = '60s'; `
    + `select json_agg(t) from (select ${cols} from public.video_posts union all select ${cols} from public.quiet_panic_posts) t; commit;`;
}

/** Pure. Parses the JSON the query returns (the last JSON line; transaction words are ignored). */
export function parseRows(text) {
  const line = String(text).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('[') || l.startsWith('null')).pop();
  if (!line) throw new Error('no rows JSON in the output');
  return JSON.parse(line) ?? [];
}

function printBucket(bucket, result) {
  console.log(`[storage] ${bucket}`);
  for (const g of GROUPS) {
    const e = result.groups[g];
    const mb = (e.bytes / 1048576).toFixed(1);
    console.log(`  ${g.padEnd(22)} ${String(e.count).padStart(6)} files  ${mb.padStart(9)} MB`);
  }
  if (result.sizeNotRead) console.log(`  ${result.sizeNotRead} file(s) had no size in the listing: counted, bytes not added`);
}

async function listRoot(url, key, bucket) {
  const out = [];
  let offset = 0;
  for (;;) {
    const res = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: '', limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`storage list failed for ${bucket} (HTTP ${res.status})`);
    const page = await res.json();
    for (const o of page) if (o.id) out.push({ name: o.name, size: Number(o.metadata?.size) });
    if (page.length < 1000) break;
    offset += 1000;
  }
  return out;
}

async function main() {
  const live = process.argv.includes('--live') && process.env.STORAGE_DRY_RUN_READ === '1';
  if (!live) {
    console.log('NOT READ: file storage. Run with --live and STORAGE_DRY_RUN_READ=1 after 22:30 IST with Chat\'s word. Nothing read or changed.');
    return;
  }
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const dbUrl = (process.env.CI_READONLY_DB_URL ?? '').trim();
  if (!url || !key || !dbUrl) throw new Error('missing one of NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CI_READONLY_DB_URL');
  const q = spawnSync('psql', [dbUrl, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', rowsQuery()], { encoding: 'utf8', timeout: 120000 });
  if (q.error || q.status !== 0) throw new Error('post rows could not be read (read-only role)');
  const rows = parseRows(q.stdout);
  for (const bucket of BUCKETS) {
    const files = await listRoot(url, key, bucket);
    printBucket(bucket, classifyFiles(files, rows, bucket));
  }
  console.log('Nothing deleted. Superseded files are not classified.');
}

if (process.argv[1] && /storage-dry-run\.mjs$/.test(process.argv[1])) {
  main().catch((e) => { console.error(`storage dry run failed: ${e.message}`); process.exitCode = 1; });
}
