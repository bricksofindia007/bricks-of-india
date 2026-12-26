// Catalogue audit part 4 (order 90 E1): every shop that is switched on is checked on its own newest row.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { storeFreshnessProblems } from '../scripts/lib/store-newest';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86400000).toISOString();

describe('catalogue audit: per-shop newest row', () => {
  it('a shop that has only old rows is a failure, even when another shop is fresh', () => {
    const problems = storeFreshnessProblems(['toycra', 'mybrickhouse'], { toycra: daysAgo(0.1), mybrickhouse: daysAgo(30) }, NOW);
    expect(problems).toEqual([{ kind: 'stale', store: 'mybrickhouse', days: expect.any(Number) }]);
    expect((problems[0] as { days: number }).days).toBeGreaterThan(29);
  });

  it('a switched-on shop without any row is a failure', () => {
    expect(storeFreshnessProblems(['toycra', 'newshop'], { toycra: daysAgo(1) }, NOW)).toEqual([{ kind: 'no_rows', store: 'newshop' }]);
  });

  it('fresh shops pass; a shop within the limit is not stale', () => {
    expect(storeFreshnessProblems(['toycra', 'mybrickhouse'], { toycra: daysAgo(1), mybrickhouse: daysAgo(7.5) }, NOW)).toEqual([]);
  });

  it('the audit asks each enabled shop for its own newest row, not one page of all rows newest first', () => {
    const src = readFileSync(join(__dirname, '..', 'scripts', 'catalogue-audit.ts'), 'utf8');
    expect(src).toContain("from('stores')");
    expect(src).toContain("eq('display_enabled', true)");
    expect(src).toMatch(/\.eq\('store_id', [a-zA-Z]+\)[\s\S]{0,120}\.limit\(1\)/);
    expect(src).toContain('storeFreshnessProblems');
  });
});
