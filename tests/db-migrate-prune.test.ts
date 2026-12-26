// C-N67 (D-2026-12-15-03): the backup prune removes copies older than 30 days, never the newest 2 of each table, and
// prunes nothing when the copies cannot be read.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BACKUP_RETENTION_DAYS,
  KEEP_NEWEST_BACKUPS,
  backupsToPrune,
  parsePruneRows,
  pruneRowsSql,
  safePruneList,
} from '../scripts/ci/db-migrate.mjs';

describe('backupsToPrune: old copies go, the newest copies of each table stay', () => {
  it('keeps the newest two of a table even when both are older than the retention', () => {
    const rows = [
      { backup_table: 'accounts_2026_10_01', old: true, rn: 2 },
      { backup_table: 'accounts_2026_11_01', old: true, rn: 1 },
    ];
    expect(backupsToPrune(rows)).toEqual([]);
  });

  it('prunes an old copy that is third or older in its table', () => {
    const rows = [
      { backup_table: 'sets_new', old: false, rn: 1 },
      { backup_table: 'sets_mid', old: true, rn: 2 },
      { backup_table: 'sets_old', old: true, rn: 3 },
    ];
    expect(backupsToPrune(rows)).toEqual(['sets_old']);
  });

  it('never prunes a copy inside the retention, even when it is not among the newest two', () => {
    const rows = [
      { backup_table: 'news_1', old: false, rn: 1 },
      { backup_table: 'news_2', old: false, rn: 2 },
      { backup_table: 'news_3', old: false, rn: 3 },
    ];
    expect(backupsToPrune(rows)).toEqual([]);
  });

  it('the keep count is two and the retention is thirty days', () => {
    expect(KEEP_NEWEST_BACKUPS).toBe(2);
    expect(BACKUP_RETENTION_DAYS).toBe(30);
  });
});

describe('pruneRowsSql: ranks each table by age and flags the 30-day cutoff', () => {
  it('ranks within each source table, newest first, and uses the retention interval', () => {
    const sql = pruneRowsSql(30);
    expect(sql).toContain('partition by source_table');
    expect(sql).toContain('order by created_at desc');
    expect(sql).toContain("interval '30 days'");
    expect(sql).toContain('from boi_backups.manifest');
  });
});

describe('parsePruneRows: reads the psql output and fails closed on a bad line', () => {
  it('parses name, old flag and rank', () => {
    expect(parsePruneRows('accounts_a|t|3\nsets_b|f|1\n')).toEqual([
      { backup_table: 'accounts_a', old: true, rn: 3 },
      { backup_table: 'sets_b', old: false, rn: 1 },
    ]);
  });

  it('an empty result is an empty list, not an error', () => {
    expect(parsePruneRows('')).toEqual([]);
  });

  it('a malformed line throws', () => {
    expect(() => parsePruneRows('accounts_a|maybe|3')).toThrow(/unreadable manifest row/);
    expect(() => parsePruneRows('accounts_a|t|x')).toThrow(/unreadable manifest row/);
    expect(() => parsePruneRows('|t|1')).toThrow(/unreadable manifest row/);
  });
});

describe('safePruneList: when the copies cannot be read, nothing is pruned', () => {
  it('a failing read returns an empty list and the reason', () => {
    const out = safePruneList(() => {
      throw new Error('could not connect');
    });
    expect(out.list).toEqual([]);
    expect(out.error).toBe('could not connect');
  });

  it('a malformed read returns an empty list, not a partial one', () => {
    const out = safePruneList(() => 'sets_old|t|3\nbroken line');
    expect(out.list).toEqual([]);
    expect(out.error).toMatch(/unreadable manifest row/);
  });

  it('a good read returns the prunable copies and no error', () => {
    const out = safePruneList(() => 'sets_old|t|3\nsets_new|f|1');
    expect(out).toEqual({ list: ['sets_old'], error: null });
  });
});

describe('the prune in db-migrate uses the helper, not the old query', () => {
  it('main calls safePruneList with pruneRowsSql and no longer builds the 30-day query inline', () => {
    const src = readFileSync('scripts/ci/db-migrate.mjs', 'utf8');
    expect(src).toContain('safePruneList(() => r(pruneRowsSql(BACKUP_RETENTION_DAYS)))');
    expect(src).not.toMatch(/select backup_table from boi_backups\.manifest where created_at < now\(\)/);
  });
});
