// Tests for the database copies dry run (scripts/db-copies-dry-run.mjs). Made-up copies; no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCopies, copiesQuery, parseCopies } from './db-copies-dry-run.mjs';

const NOW = Date.parse('2026-12-25T06:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400e3).toISOString();
const copy = (table, stamp, days, size = 1048576) => ({ backup_table: `${table}__${stamp}`, source_table: table, row_count: 10, created_at: daysAgo(days), size_bytes: size });

test('the newest two copies of a table are kept even when they are old', () => {
  const rows = [copy('public__sets', 'a', 90), copy('public__sets', 'b', 60)];
  const p = planCopies(rows, { nowMs: NOW });
  assert.equal(p.prune.length, 0);
  assert.equal(p.keep.length, 2);
  assert.match(p.keep[0].reason, /newest 2/);
});

test('a copy older than 30 days beyond the newest two is a prune candidate', () => {
  const rows = [copy('public__sets', 'a', 3), copy('public__sets', 'b', 10), copy('public__sets', 'c', 45)];
  const p = planCopies(rows, { nowMs: NOW });
  assert.deepEqual(p.prune.map((r) => r.backup_table), ['public__sets__c']);
  assert.equal(p.pruneBytes, 1048576);
});

test('exactly 30 days is not yet pruned; just over is', () => {
  const rows = [copy('t', 'a', 1), copy('t', 'b', 2), copy('t', 'c', 30), copy('t', 'd', 31)];
  const p = planCopies(rows, { nowMs: NOW });
  assert.deepEqual(p.prune.map((r) => r.backup_table), ['t__d']);
});

test('each source table is planned on its own: two old copies of one table keep the newest two of that table', () => {
  const rows = [copy('a', '1', 50), copy('a', '2', 40), copy('b', '1', 50)];
  const p = planCopies(rows, { nowMs: NOW });
  assert.equal(p.prune.length, 0);
  assert.equal(p.keep.length, 3);
});

test('a copy with no readable date is kept, never pruned', () => {
  const rows = [copy('t', 'a', 1), copy('t', 'b', 2), { backup_table: 't__x', source_table: 't', row_count: 1, created_at: null, size_bytes: 5 }];
  const p = planCopies(rows, { nowMs: NOW });
  assert.equal(p.prune.length, 0);
  assert.ok(p.keep.some((r) => /no readable date/.test(r.reason)));
});

test('the copies query is read only and reads the manifest', () => {
  const q = copiesQuery();
  assert.match(q, /^begin read only;/);
  assert.match(q, /from boi_backups\.manifest/);
  assert.doesNotMatch(q, /insert|update|delete|drop|grant|truncate/i);
});

test('the copies are parsed from the JSON line; a missing line is an error', () => {
  const out = 'BEGIN\nSET\n[{"backup_table":"t__a","source_table":"t","row_count":1,"created_at":"2026-12-01T00:00:00Z","size_bytes":"42"}]\nCOMMIT\n';
  assert.deepEqual(parseCopies(out)[0].size_bytes, 42);
  assert.throws(() => parseCopies('BEGIN\nCOMMIT\n'), /no copies JSON/);
});
