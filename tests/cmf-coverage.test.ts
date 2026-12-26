import { describe, it, expect } from 'vitest';
import { coverageLines } from '../scripts/lib/cmf-coverage.mjs';
import { CMF_SERIES } from '../scripts/lib/cmf-series.mjs';

describe('figure coverage line', () => {
  const series = [
    { base: '1', name: 'Old', year: 2020 },
    { base: '2', name: 'Due', year: 2026 },
    { base: '3', name: 'Later', year: 2027 },
  ];
  it('reports a due series with no rows, and nothing else', () => {
    const lines = coverageLines(series, 2026, new Map([['1', 5]]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('MISSING Due (2');
  });
  it('is empty when every due series has rows', () => {
    expect(coverageLines(series, 2026, new Map([['1', 5], ['2', 12]]))).toEqual([]);
  });
  it('the shared list still holds the 2026 series', () => {
    expect(CMF_SERIES.some((s) => s.base === '71053' && s.year === 2026)).toBe(true);
  });
});
