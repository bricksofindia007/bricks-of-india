// Stale admin sign-in attempt rows: the rule, the dry run, and that a blocked row is never removed by age.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain .mjs helper without types
import { staleLoginAttemptsFilter, purgeLoginAttempts, LOGIN_ATTEMPT_DAYS } from '../scripts/lib/login-attempts-cleanup.mjs';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function fakeQuery(log: string[], result: { count?: number; error?: { message: string } | null } = { count: 2 }) {
  const b: any = {
    lt: (c: string, v: string) => { log.push(`lt ${c} ${v}`); return b; },
    or: (v: string) => { log.push(`or ${v}`); return b; },
    then: (res: (x: unknown) => void) => res(result),
  };
  return b;
}

function fakeSupabase(log: string[], counted: number, deleted: number) {
  return {
    from: (table: string) => ({
      select: (_c: string, _o: unknown) => { log.push(`select ${table}`); return fakeQuery(log, { count: counted, error: null }); },
      delete: (_o: unknown) => { log.push(`delete ${table}`); return fakeQuery(log, { count: deleted, error: null }); },
    }),
  };
}

describe('stale login attempts', () => {
  it('uses 30 days and keeps blocked rows', () => {
    expect(LOGIN_ATTEMPT_DAYS).toBe(30);
    const log: string[] = [];
    staleLoginAttemptsFilter(fakeQuery(log), NOW);
    expect(log[0]).toBe(`lt window_start ${new Date(NOW - 30 * DAY).toISOString()}`);
    expect(log[1]).toBe(`or blocked_until.is.null,blocked_until.lt.${new Date(NOW).toISOString()}`);
  });

  it('a dry run counts and deletes nothing', async () => {
    const log: string[] = [];
    const lines: string[] = [];
    const n = await purgeLoginAttempts(fakeSupabase(log, 2, 2), { dryRun: true, nowMs: NOW, log: (s: string) => lines.push(s) });
    expect(n).toBe(2);
    expect(log.some((x) => x.startsWith('delete'))).toBe(false);
    expect(lines[0]).toContain('dry run');
  });

  it('a live run deletes the stale rows through the same filter', async () => {
    const log: string[] = [];
    const n = await purgeLoginAttempts(fakeSupabase(log, 3, 3), { dryRun: false, nowMs: NOW, log: () => {} });
    expect(n).toBe(3);
    expect(log.filter((x) => x.startsWith('delete login_attempts')).length).toBe(1);
  });
});
