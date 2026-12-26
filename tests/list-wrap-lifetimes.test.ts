// Order 89 amendment 2, 2(d): a list wrapped twice (an outer cache or a page's ISR around a shared KV copy) may not
// live longer than the copy inside it. The outer life is the page's revalidate literal or the storedCache revalidate;
// the inner life is the shared copy's clock (LIST_CLOCKS, kv-list-cache.ts) or the list's own life.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { ROUTE_CADENCE } from '@/lib/route-cadence';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';

const SRC = join(process.cwd(), 'src');
const src = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
const literal = (rel: string) => {
  const m = src(rel).match(/^export const revalidate = (\d+);/m);
  if (!m) throw new Error(`${rel}: no literal revalidate export`);
  return Number(m[1]);
};

// Table of every list wrapped twice, with the route it shows on. Inner lives are in seconds.
// Home, reviews, opinion and author are NOT in this table: order 89 amendment 3, point 3 put their page lives
// back to main's (86400). The live build renders those pages on request, so the number changes nothing there,
// and the outer-life rule is not asserted for them here.
const ROUTE_LISTS: Array<{ route: string; file: string; innerSeconds: number; inner: string }> = [
  { route: '/upcoming-sets', file: 'app/upcoming-sets/page.tsx', innerSeconds: LIST_CLOCKS.upcomingSets / 1000, inner: 'upcoming sets (LIST_CLOCKS.upcomingSets)' },
];

describe('a page is never older than the shared list it shows', () => {
  it.each(ROUTE_LISTS)('$route: page revalidate ≤ $inner', ({ file, innerSeconds }) => {
    expect(literal(file)).toBeLessThanOrEqual(innerSeconds);
  });

  it.each(ROUTE_LISTS)('$route: route registry matches the page export', ({ route, file }) => {
    expect(ROUTE_CADENCE[route]).toBe(literal(file));
  });

  it('news: the list wrapper lives no longer than its hourly copy, under a new copy name', () => {
    const news = src('app/news/page.tsx');
    expect(news).toMatch(/\{ revalidate: LIST_PAGE_COPY_SECONDS \}/);
    expect(news).toMatch(/'news-page-all-articles-hourly'/);
    expect(news).not.toMatch(/'news-page-all-articles'\]/);
    expect(LIST_PAGE_COPY_SECONDS).toBeLessThanOrEqual(LIST_CLOCKS.news / 1000);
  });

  it('the default set order: its wrapper lives no longer than the copy under it (24 h)', () => {
    expect(READ_REVALIDATE_SECONDS).toBeLessThanOrEqual(LIST_CLOCKS.setsOrder / 1000);
  });
});
