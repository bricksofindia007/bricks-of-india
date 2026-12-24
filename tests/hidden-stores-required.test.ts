// A failed or empty store list is an error on the cached list pages and the article pipelines, never "no prices".
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

afterEach(() => {
  vi.doUnmock('@/lib/kv-list-cache');
  vi.doUnmock('@/lib/supabase');
  vi.doUnmock('@/lib/stores');
  vi.resetModules();
});

// A client whose every table read returns the same result (no rows, or rows for one call).
function emptyDb() {
  const b: any = {
    select: () => b, eq: () => b, order: () => b, neq: () => b, not: () => b, in: () => b, gt: () => b, lte: () => b,
    gte: () => b, like: () => b, limit: () => b, maybeSingle: () => b, range: () => b,
    then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
  };
  return { from: () => b };
}

describe('requireEnabledStoreIds', () => {
  it('throws when the store list is empty', async () => {
    vi.resetModules();
    vi.doMock('@/lib/kv-list-cache', () => ({ cachedList: async () => [], LIST_CLOCKS: { stores: 1000 } }));
    vi.doMock('@/lib/supabase', () => ({ createServerClient: () => emptyDb() }));
    const { requireEnabledStoreIds } = await import('../src/lib/stores');
    await expect(requireEnabledStoreIds()).rejects.toThrow(/no enabled stores/);
  });

  it('returns the enabled ids when the list is read', async () => {
    vi.resetModules();
    vi.doMock('@/lib/kv-list-cache', () => ({
      cachedList: async () => [{ id: 'mybrickhouse', name: 'x', site_url: '', display_order: 1, affiliate_note: null, price_precision: 0 }],
      LIST_CLOCKS: { stores: 1000 },
    }));
    vi.doMock('@/lib/supabase', () => ({ createServerClient: () => emptyDb() }));
    const { requireEnabledStoreIds } = await import('../src/lib/stores');
    expect([...(await requireEnabledStoreIds())]).toEqual(['mybrickhouse']);
  });
});

describe('requireEnabledStoreIdsFrom (article pipelines)', () => {
  it('throws on an empty list and on a read error, and returns the ids otherwise', async () => {
    const { requireEnabledStoreIdsFrom } = await import('../src/lib/store-filter');
    const client = (result: { data: unknown; error: unknown }) => {
      const b: any = { select: () => b, eq: () => b, then: (r: (v: unknown) => void) => r(result) };
      return { from: () => b };
    };
    await expect(requireEnabledStoreIdsFrom(client({ data: [], error: null }))).rejects.toThrow(/no enabled stores/);
    await expect(requireEnabledStoreIdsFrom(client({ data: null, error: { message: 'down' } }))).rejects.toThrow(/down/);
    expect(await requireEnabledStoreIdsFrom(client({ data: [{ id: 'toycra' }], error: null }))).toEqual(['toycra']);
  });
});

describe('the four cached list pages stop on a missing store list', () => {
  it('sitemap rejects when the store list is unavailable', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabase', () => ({ createServerClient: () => emptyDb() }));
    vi.doMock('@/lib/stores', () => ({
      enabledStoreIds: async () => new Set(),
      requireEnabledStoreIds: async () => { throw new Error('store list unavailable'); },
    }));
    const mod = await import('../src/app/sitemap');
    await expect(mod.default()).rejects.toThrow(/store list unavailable/);
  });

  it('theme index rejects when the store list is unavailable', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabase', () => ({ createServerClient: () => emptyDb() }));
    vi.doMock('@/lib/stores', () => ({
      enabledStoreIds: async () => new Set(),
      requireEnabledStoreIds: async () => { throw new Error('store list unavailable'); },
    }));
    const mod = await import('../src/lib/theme-index');
    await expect(mod.loadThemeIndex('Star Wars', 'star-wars')).rejects.toThrow(/store list unavailable/);
  });

  it('the sets price list and price drops use the required helper, not the lenient one', () => {
    for (const f of ['src/app/sets/page.tsx', 'src/app/lab/price-drops/page.tsx']) {
      const src = read(f);
      expect(src, f).toMatch(/await requireEnabledStoreIds\(\)/);
      expect(src, f).not.toMatch(/await enabledStoreIds\(\)/);
    }
  });
});

describe('the set page price side and the article pipelines', () => {
  it('the set page keeps only enabled stores in its shared price read (every price, own and related)', () => {
    const page = read('src/app/sets/[slug]/page.tsx');
    expect(page).toMatch(/const enabled = await requireEnabledStoreIds\(\);/);
    const prices = read('src/lib/set-page-prices.ts');
    expect(prices).toMatch(/enabled\.has\(r\.store_id\)/);
    expect(prices).toMatch(/keepEnabled\(enabledRows\.filter\(\(r\) => r\.set_id === setNumber\), enabled\)/);
  });

  it('the article writers filter store rows by the enabled list', () => {
    expect(read('src/lib/gate14-facts.ts')).toMatch(/\.in\('store_id', enabledStores\)/);
    expect(read('src/lib/generate-body.ts')).toMatch(/\.in\('store_id', enabledStores\)/);
    expect(read('src/lib/publish-draft.ts')).toMatch(/enabledStores\.includes\(row\.store_id\)/);
  });

  it('brickmas-bash has no unused store-filter import', () => {
    expect(read('src/app/brickmas-bash/page.tsx')).not.toMatch(/import \{ keepEnabled \}/);
  });
});
