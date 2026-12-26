// Order 0620: on the no-storage build, price reads are not held in the data cache (12 Dec 2026: a one-hour in-memory copy at
// most, to cut database egress), and the current production build keeps its data cache. Pins the helper and the price reads that use it.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

async function loadHelper(env: Record<string, string | undefined>) {
  for (const k of ['NEXT_PUBLIC_BOI_NO_STORAGE']) delete process.env[k];
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
  vi.resetModules();
  vi.doMock('next/cache', () => ({
    unstable_cache: (fn: unknown) => ({ cached: true, fn }),
    unstable_noStore: () => undefined,
  }));
  return import('../src/lib/no-storage-render');
}

afterEach(() => {
  delete process.env.NEXT_PUBLIC_BOI_NO_STORAGE;
  delete process.env.NEXT_PUBLIC_BOI_NO_STORAGE;
  vi.doUnmock('next/cache');
  vi.resetModules();
});

describe('storedCache', () => {
  it('on the no-storage build the read is kept in memory for its window, at most one hour (12 Dec 2026, egress)', async () => {
    const m = await loadHelper({ NEXT_PUBLIC_BOI_NO_STORAGE: '1' });
    m.clearMemoryWindow();
    let calls = 0;
    const read = m.storedCache(async () => ++calls, ['k-window'], { revalidate: 3600 });
    expect(await read()).toBe(1);
    expect(await read()).toBe(1);
    expect(calls).toBe(1);
  }, 20_000); // the first import compiles the helper's module graph; under a full parallel run that alone can pass 5 s
  it('on the no-storage build a window of 0 keeps nothing: every call reads again', async () => {
    const m = await loadHelper({ NEXT_PUBLIC_BOI_NO_STORAGE: '1' });
    let calls = 0;
    const fn = async () => ++calls;
    const wrapped = m.storedCache(fn, ['k'], { revalidate: 0 });
    expect(await wrapped()).toBe(1);
    expect(await wrapped()).toBe(2);
    expect(calls).toBe(2);
  });
  it('on the current production build it is unstable_cache with the same arguments', async () => {
    const m = await loadHelper({});
    const fn = async () => 1;
    const wrapped = m.storedCache(fn, ['k'], { revalidate: 86400 }) as unknown as { cached: boolean; fn: unknown };
    expect(wrapped.cached).toBe(true);
    expect(wrapped.fn).toBe(fn);
  });
});

describe('the price reads use it', () => {
  it('the set page price reads go through storedCache, and the page does not call unstable_noStore (ISR route: it throws there)', () => {
    const page = read('src/app/sets/[slug]/page.tsx');
    expect(page).toMatch(/storedCache\(async \(\) => \{/);
    // The facts copy (readRpc) and the not-found slug resolver are the page's stored reads; prices come from the shared lists.
    expect(page.split('storedCache(async () => {').length - 1).toBe(3);
    expect(page).toContain('await readSetPrices(setNumber, relatedNumbers)');
    expect(page).not.toMatch(/unstable_cache\(async/);
    expect(page).not.toMatch(/renderPerRequestOnNoStorageBuild/);
  });
  it('the sets list store-price read goes through the shared 4 h copy; the default order skeleton stays cached', () => {
    const list = read('src/app/sets/page.tsx');
    expect(list).toMatch(/const getAllSetsStorePrices = async/);
    expect(list).toContain('await readStorePriceRows()');
    expect(list).toContain("from '@/lib/sets-skeleton'");
    expect(read('src/lib/sets-skeleton.ts')).toMatch(/export const getSetsSkeleton = storedCache\(/);
  });
  it('the price drops current prices come from the shared price list; the computed drops are a 4 h shared copy', () => {
    const s = read('src/app/lab/price-drops/page.tsx');
    expect(s).toMatch(/await readStorePriceRows\(\)/);
    expect(s).toMatch(/const getPriceDropsData = \(\) => cachedValue\('price-drops', LIST_CLOCKS\.priceDrops/);
  });
  it('the price pages carry the price window (the per-request rule is in the root layout, order 0710)', () => {
    for (const f of ['src/lib/price-summary-copy.ts', 'src/app/deals/page.tsx', 'src/lib/review-prices.ts']) {
      expect(read(f), f).toContain('createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS })');
    }
  });
  it('the shared Supabase fetch wrapper keeps the production window; no-store only on the flag (order 0710)', () => {
    const sb = read('src/lib/supabase.ts');
    expect(sb).toContain('const window = NO_STORAGE_BUILD ? 0 : seconds;');
    expect(sb).toContain('next: { revalidate: window }');
  });
});
