// Order 89 amendment 2, 2(d): a list wrapped twice (an outer cache or a page's ISR around a shared KV copy) may not
// live longer than the copy inside it. The outer life is the page's revalidate literal or the storedCache revalidate;
// the inner life is the shared copy's clock (LIST_CLOCKS, kv-list-cache.ts) or the list's own life.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { LIST_PAGE_REVALIDATE_SECONDS, ROUTE_CADENCE } from '@/lib/route-cadence';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';

const SRC = join(process.cwd(), 'src');
const src = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
const literal = (rel: string) => {
  const m = src(rel).match(/^export const revalidate = (\d+);/m);
  if (!m) throw new Error(`${rel}: no literal revalidate export`);
  return Number(m[1]);
};

// Table of every list wrapped twice, with the route it shows on. Inner lives are in seconds.
const ROUTE_LISTS: Array<{ route: string; file: string; innerSeconds: number; inner: string }> = [
  { route: '/', file: 'app/page.tsx', innerSeconds: LIST_CLOCKS.home / 1000, inner: 'home copy (LIST_CLOCKS.home)' },
  { route: '/reviews', file: 'app/reviews/page.tsx', innerSeconds: LIST_CLOCKS.reviews / 1000, inner: 'reviews list (LIST_CLOCKS.reviews)' },
  { route: '/opinion', file: 'app/opinion/page.tsx', innerSeconds: LIST_PAGE_COPY_SECONDS, inner: 'opinion list (life 1 h by lifeFor)' },
  { route: '/author/[slug]', file: 'app/author/[slug]/page.tsx', innerSeconds: LIST_PAGE_COPY_SECONDS, inner: 'author news list (life 1 h by lifeFor)' },
  { route: '/upcoming-sets', file: 'app/upcoming-sets/page.tsx', innerSeconds: LIST_CLOCKS.upcomingSets / 1000, inner: 'upcoming sets (LIST_CLOCKS.upcomingSets)' },
];

describe('a page is never older than the shared list it shows', () => {
  it.each(ROUTE_LISTS)('$route: page revalidate ≤ $inner', ({ file, innerSeconds }) => {
    expect(literal(file)).toBeLessThanOrEqual(innerSeconds);
  });

  it.each(ROUTE_LISTS)('$route: route registry matches the page export', ({ route, file }) => {
    expect(ROUTE_CADENCE[route]).toBe(literal(file));
  });

  it('the list pages use the hourly list constant', () => {
    expect(LIST_PAGE_REVALIDATE_SECONDS).toBe(LIST_PAGE_COPY_SECONDS);
    expect(LIST_PAGE_REVALIDATE_SECONDS).toBeLessThanOrEqual(LIST_CLOCKS.news / 1000);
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
