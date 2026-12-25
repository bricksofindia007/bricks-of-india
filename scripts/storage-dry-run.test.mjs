// Tests for the file storage dry run (scripts/storage-dry-run.mjs). Made-up rows and names; no network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFiles, parseRows, rowsQuery, GROUPS } from './storage-dry-run.mjs';

const NOW = Date.parse('2026-12-25T06:00:00Z');
const old = '2026-12-20T00:00:00Z';   // well past the 72-hour guard
const fresh = '2026-12-25T05:00:00Z'; // inside the guard

test('the groups are the five the order names', () => {
  assert.deepEqual([...GROUPS], ['posted or discarded', 'posted, inside guard', 'in use', 'orphaned', 'set file']);
});

test('a posted row past the guard puts its file in posted or discarded', () => {
  const rows = [{ status: 'posted_both', posted_at: old, created_at: old, storage_url: 'https://x/storage/v1/object/public/social-assets/a.mp4' }];
  const r = classifyFiles([{ name: 'a.mp4', size: 1048576 }], rows, 'social-assets', NOW);
  assert.equal(r.groups['posted or discarded'].count, 1);
  assert.equal(r.groups['posted or discarded'].bytes, 1048576);
});

test('a posted row inside the 72-hour guard is not yet taken', () => {
  const rows = [{ status: 'posted_both', posted_at: fresh, created_at: fresh, storage_url: 'https://x/storage/v1/object/public/social-assets/b.mp4' }];
  const r = classifyFiles([{ name: 'b.mp4', size: 10 }], rows, 'social-assets', NOW);
  assert.equal(r.groups['posted, inside guard'].count, 1);
  assert.equal(r.groups['posted or discarded'].count, 0);
});

test('a file named by a row that is not terminal is in use', () => {
  const rows = [{ status: 'approved', posted_at: null, created_at: old, storage_url: 'https://x/storage/v1/object/public/social-assets/c.mp4' }];
  assert.equal(classifyFiles([{ name: 'c.mp4', size: 5 }], rows, 'social-assets', NOW).groups['in use'].count, 1);
});

test('a file that a live row and a posted row both name is in use, not posted', () => {
  const rows = [
    { status: 'posted_both', posted_at: old, created_at: old, storage_url: 'https://x/storage/v1/object/public/social-assets/d.mp4' },
    { status: 'approved', posted_at: null, created_at: old, storage_url: 'https://x/storage/v1/object/public/social-assets/d.mp4' },
  ];
  const r = classifyFiles([{ name: 'd.mp4', size: 5 }], rows, 'social-assets', NOW);
  assert.equal(r.groups['in use'].count, 1);
  assert.equal(r.groups['posted or discarded'].count, 0);
});

test('a file no row names is orphaned', () => {
  const r = classifyFiles([{ name: 'stray.png', size: 7 }], [], 'quiet-panic-assets', NOW);
  assert.equal(r.groups.orphaned.count, 1);
});

test('a root file named by a set number is a set file, not classified here', () => {
  const r = classifyFiles([{ name: '76342-1_feed.jpg', size: 9 }], [], 'social-assets', NOW);
  assert.equal(r.groups['set file'].count, 1);
  assert.equal(r.groups.orphaned.count, 0);
});

test('a size the listing does not give is counted, its bytes are not invented', () => {
  const r = classifyFiles([{ name: 'e.mp4', size: null }], [], 'quiet-panic-assets', NOW);
  assert.equal(r.groups.orphaned.count, 1);
  assert.equal(r.groups.orphaned.bytes, 0);
  assert.equal(r.sizeNotRead, 1);
});

test('each file goes in exactly one group', () => {
  const files = [{ name: 'f.mp4', size: 1 }, { name: 'g.mp4', size: 2 }];
  const rows = [{ status: 'discarded', posted_at: null, created_at: old, storage_url: 'https://x/storage/v1/object/public/social-assets/f.mp4' }];
  const r = classifyFiles(files, rows, 'social-assets', NOW);
  const total = GROUPS.reduce((s, g) => s + r.groups[g].count, 0);
  assert.equal(total, files.length);
});

test('the rows query is read only and reads the two post tables', () => {
  const q = rowsQuery();
  assert.match(q, /^begin read only;/);
  assert.match(q, /from public\.video_posts/);
  assert.match(q, /from public\.quiet_panic_posts/);
  assert.doesNotMatch(q, /insert|update|delete|drop|grant/i);
});

test('the rows are parsed from the JSON line; a missing line is an error', () => {
  const out = 'BEGIN\nSET\n[{"id":1,"status":"posted_both"}]\nCOMMIT\n';
  assert.deepEqual(parseRows(out), [{ id: 1, status: 'posted_both' }]);
  assert.throws(() => parseRows('BEGIN\nCOMMIT\n'), /no rows JSON/);
});
