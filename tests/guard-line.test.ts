import { describe, expect, it } from 'vitest';
import { guardClosedLine } from '../scripts/lib/guard-line.mjs';

describe('the one guard line in the daily brief', () => {
  it('is null while the guard is open', () => {
    expect(guardClosedLine({ guard: { closed: false } })).toBeNull();
    expect(guardClosedLine({})).toBeNull();
  });
  it('says since when, and which jobs wait, while closed', () => {
    const line = guardClosedLine({ guard: { closed: true, closedSince: '2026-12-22T10:00:00Z', held: { radar: {}, brief: {} } } });
    expect(line).toContain('Quota guard closed since');
    expect(line).toContain('Jobs waiting: brief, radar.');
  });
  it('says none yet when closed with no job held', () => {
    expect(guardClosedLine({ guard: { closed: true, closedSince: '2026-12-22T10:00:00Z', held: {} } })).toContain('none yet');
  });
});
