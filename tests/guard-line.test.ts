import { describe, expect, it } from 'vitest';
import { guardClosedLine, heldJobs } from '../scripts/lib/guard-line.mjs';

describe('the one guard line in the daily brief', () => {
  it('is null while every guard is open', () => {
    expect(guardClosedLine({ guards: { read: { closed: false }, upload: { closed: false } } })).toBeNull();
    expect(guardClosedLine({})).toBeNull();
  });
  it('says since when, which guards, and which jobs wait, while one is closed', () => {
    const line = guardClosedLine({ guards: {
      upload: { closed: true, closedSince: '2026-12-22T10:00:00Z', held: { 'vidp4-generate': {} } },
      read: { closed: false },
    } });
    expect(line).toContain('Quota guard closed since');
    expect(line).toContain('(upload)');
    expect(line).toContain('Jobs waiting: vidp4-generate.');
  });
  it('takes the earliest closing time, and lists the jobs of every closed guard once', () => {
    const line = guardClosedLine({ guards: {
      read: { closed: true, closedSince: '2026-12-23T10:00:00Z', held: { radar: {}, brief: {} } },
      write: { closed: true, closedSince: '2026-12-22T10:00:00Z', held: { radar: {} } },
    } });
    expect(line).toContain('(read, write)');
    expect(line).toContain('Jobs waiting: brief, radar.');
  });
  it('says none yet when closed with no job held', () => {
    expect(guardClosedLine({ guards: { read: { closed: true, closedSince: '2026-12-22T10:00:00Z', held: {} } } })).toContain('none yet');
  });
  it('heldJobs lists every job any guard holds, for the stale-job watchdog', () => {
    expect(heldJobs({ guards: { read: { held: { radar: {} } }, upload: { held: { radar: {}, 'vidp4-generate': {} } } } })).toEqual(['radar', 'vidp4-generate']);
    expect(heldJobs({})).toEqual([]);
  });
});
