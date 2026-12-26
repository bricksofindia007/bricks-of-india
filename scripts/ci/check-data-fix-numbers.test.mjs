// Tests for scripts/ci/check-data-fix-numbers.mjs. Pure functions and a fake API; no network.
import { describe, it, expect } from 'vitest';
import { checkDataFix, checkRollback, boiIssueOf, isRealNumber, LookupError } from './check-data-fix-numbers.mjs';

const real = new Set([1264, 1265, 1250, 142, 455, 1271]);

describe('data-fix numbers', () => {
  it('catches a new file whose number is not this pull request number', () => {
    // The 26 December case: a file numbered 1265 added in pull request 1264.
    const p = checkDataFix({ path: 'supabase/data-fixes/1265-cmf-series-second-file.sql', text: '-- boi:issue 1265\n', isNew: true, prNumber: 1264, realNumbers: real });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/must carry this pull request's number 1264, not 1265/);
  });

  it('passes a new file in its own pull request', () => {
    expect(checkDataFix({ path: 'supabase/data-fixes/1270-x.sql', text: '-- boi:issue 1270\n', isNew: true, prNumber: 1270, realNumbers: real })).toEqual([]);
  });

  it('fails when the declared issue differs from the file name', () => {
    expect(checkDataFix({ path: 'supabase/data-fixes/455-x.sql', text: '-- boi:issue 456\n', isNew: false, prNumber: null, realNumbers: real })).toHaveLength(1);
  });

  it('fails an old file whose number is not a real issue or pull request', () => {
    expect(checkDataFix({ path: 'supabase/data-fixes/999-x.sql', text: '-- boi:issue 999\n', isNew: false, prNumber: null, realNumbers: real })).toHaveLength(1);
  });

  it('passes an old file whose number is real and matches its declaration', () => {
    expect(checkDataFix({ path: 'supabase/data-fixes/455-correction.sql', text: '-- boi:issue 455\n', isNew: false, prNumber: null, realNumbers: real })).toEqual([]);
  });

  it('reads the declared issue from the first boi:issue line', () => {
    expect(boiIssueOf('-- boi:issue 455\n-- other')).toBe(455);
    expect(boiIssueOf('-- nothing here')).toBeNull();
  });
});

describe('rollbacks live in supabase/data-fix-rollbacks with the same name', () => {
  it('passes a rollback with the same name in that folder', () => {
    expect(checkRollback({
      fixPath: 'supabase/data-fixes/1271-guide-lego-76917-skyline.sql',
      rollbackPaths: ['supabase/data-fix-rollbacks/1271-guide-lego-76917-skyline.rollback.sql'],
    })).toEqual([]);
  });

  it('fails a rollback with the same number but another name', () => {
    expect(checkRollback({
      fixPath: 'supabase/data-fixes/1271-guide-lego-76917-skyline.sql',
      rollbackPaths: ['supabase/data-fix-rollbacks/1271-guide-other.rollback.sql'],
    })).toHaveLength(1);
  });

  it('fails a rollback in supabase/rollbacks, which is for migrations', () => {
    expect(checkRollback({
      fixPath: 'supabase/data-fixes/1270-x.sql',
      rollbackPaths: ['supabase/rollbacks/1270-x.rollback.sql'],
    })).toHaveLength(1);
  });

  it('fails a new data fix with no rollback at all', () => {
    expect(checkRollback({ fixPath: 'supabase/data-fixes/1265-cmf-series-second-file.sql', rollbackPaths: [] })).toHaveLength(1);
  });
});

describe('lookup faults are not verdicts', () => {
  const ok = async () => ({ status: 200 });
  const notFound = async () => ({ status: 404 });

  it('200 means real, 404 means not real', async () => {
    expect(await isRealNumber(1271, ok)).toBe(true);
    expect(await isRealNumber(999, notFound)).toBe(false);
  });

  it('a network error throws LookupError, not false', async () => {
    const down = async () => { throw new TypeError('fetch failed'); };
    await expect(isRealNumber(1271, down)).rejects.toBeInstanceOf(LookupError);
  });

  it('a server or rate-limit answer throws LookupError, not false', async () => {
    const limited = async () => ({ status: 403 });
    await expect(isRealNumber(1271, limited)).rejects.toBeInstanceOf(LookupError);
  });
});
