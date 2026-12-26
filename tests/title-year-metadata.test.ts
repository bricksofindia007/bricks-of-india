// Order 89 amendment 2, 2(a): a page's title is made for each page render, so the year follows the clock.
// The same page is asked twice, with the clock moved from 31 Dec to 1 Jan in India.
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Metadata } from 'next';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
// The root layout loads its fonts with next/font/local, which needs the Next build; the title does not depend on them.
vi.mock('next/font/local', () => ({ default: () => ({ variable: '', className: '', style: {} }) }));

const PAGES: Array<[string, () => Promise<{ generateMetadata: () => Metadata | Promise<Metadata> }>]> = [
  ['home', () => import('@/app/page')],
  ['blog', () => import('@/app/blog/page')],
  ['guides', () => import('@/app/guides/page')],
  ['news', () => import('@/app/news/page')],
  ['opinion', () => import('@/app/opinion/page')],
  ['themes', () => import('@/app/themes/page')],
  ['root layout', () => import('@/app/layout')],
];

function titleOf(m: Metadata): string {
  const t = m.title;
  if (typeof t === 'string') return t;
  if (t && typeof t === 'object') return String((t as { default?: string; absolute?: string }).absolute ?? (t as { default?: string }).default ?? '');
  return '';
}

describe('news description year follows the clock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the description names the year of today, before and after New Year in India', async () => {
    const mod = await import('@/app/news/page');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
    const before = await mod.generateMetadata();
    vi.setSystemTime(new Date('2027-01-01T00:30:00Z'));
    const after = await mod.generateMetadata();
    expect(String(before.description)).toContain('in the LEGO world in 2026.');
    expect(String(after.description)).toContain('in the LEGO world in 2027.');
  });
});

describe('page title year follows the clock, page by page', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(PAGES)('%s: the same page asked before and after New Year in India', async (_name, load) => {
    const mod = await load();
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(new Date('2026-12-31T12:00:00Z')); // 17:30 on 31 Dec in India
    const before = await mod.generateMetadata();

    vi.setSystemTime(new Date('2027-01-01T00:30:00Z')); // 06:00 on 1 Jan in India
    const after = await mod.generateMetadata();

    expect(titleOf(before)).toContain('2026');
    expect(titleOf(before)).not.toContain('2027');
    expect(titleOf(after)).toContain('2027');
    expect(titleOf(after)).not.toContain('2026');
  });
});
