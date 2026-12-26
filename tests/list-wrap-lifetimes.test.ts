// A list wrapped twice (an outer cache or a page's ISR around a shared KV copy) may not live longer than the copy inside it.
// Tested here: the news wrapper and the default set order. The inner life is the shared copy's clock (LIST_CLOCKS, kv-list-cache.ts).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';

const src = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('lists wrapped twice never outlive their copy', () => {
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
