// shared copies of the big reads, and the 48-hour bound on a shown price.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PRICE_SHARED_COPY_HOURS,
  SCRAPE_INTERVAL_HOURS,
  EDGE_COPY_MAX_HOURS,
  PRICE_MEMORY_HOURS,
  PRICE_BOUND_HOURS,
} from '@/lib/price-freshness';
import { LIST_CLOCKS, HOUR_MS, cachedListWith, readAllRows, type KvLike } from '@/lib/kv-list-cache';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

function memKv(): KvLike & { store: Map<string, unknown>; puts: number } {
  const store = new Map<string, unknown>();
  const kv = {
    store,
    puts: 0,
    async get(key: string) { return store.has(key) ? store.get(key) : null; },
    async put(key: string, value: string) { kv.puts += 1; store.set(key, JSON.parse(value)); },
  };
  return kv;
}

describe('the 48-hour bound on a shown price (the shared copy included)', () => {
  it('scrape gap + shared copy + edge copy + memory window is 47 hours, under 48', () => {
    const worst = SCRAPE_INTERVAL_HOURS + PRICE_SHARED_COPY_HOURS + EDGE_COPY_MAX_HOURS + PRICE_MEMORY_HOURS;
    expect(`${SCRAPE_INTERVAL_HOURS} + ${PRICE_SHARED_COPY_HOURS} + ${EDGE_COPY_MAX_HOURS} + ${PRICE_MEMORY_HOURS} = ${worst} h`)
      .toBe('24 + 4 + 18 + 1 = 47 h');
    expect(worst).toBeLessThan(PRICE_BOUND_HOURS);
  });

  it('a 6 h copy would break the bound (49 h), so the copy is 4 h', () => {
    const with6 = SCRAPE_INTERVAL_HOURS + 6 + EDGE_COPY_MAX_HOURS + PRICE_MEMORY_HOURS;
    expect(with6).toBe(49);
    expect(with6).toBeGreaterThan(PRICE_BOUND_HOURS);
  });

  it('the deals copy and the whole price-list copy both use the 4 h clock', () => {
    expect(LIST_CLOCKS.deals).toBe(PRICE_SHARED_COPY_HOURS * HOUR_MS);
    expect(LIST_CLOCKS.priceList).toBe(PRICE_SHARED_COPY_HOURS * HOUR_MS);
  });

  it('the sitemap set list (no prices in it) keeps a 24 h clock', () => {
    expect(LIST_CLOCKS.sitemapSets).toBe(24 * HOUR_MS);
  });
});

describe('a failed or partial read is an error, never a stored list', () => {
  it('readAllRows throws on a page error after a full page, and returns nothing partial', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ i }));
    const pages = [{ data: full, error: null }, { data: null, error: { message: 'boom' } }];
    let n = 0;
    await expect(readAllRows(async () => pages[n++] as any)).rejects.toThrow('boom');
  });

  it('a failed load is not stored; the last good copy is not replaced', async () => {
    const kv = memKv();
    const old = { at: 0, rows: [{ kept: true }] };
    kv.store.set('site:list:v1:all-store-prices', old);
    await expect(
      cachedListWith(kv, 'all-store-prices', LIST_CLOCKS.priceList, async () => { throw new Error('db down'); }, 10 * HOUR_MS),
    ).rejects.toThrow('db down');
    expect(kv.puts).toBe(0);
    expect(kv.store.get('site:list:v1:all-store-prices')).toEqual(old);
  });
});

describe('read counts: a fresh copy skips the database, the copy refreshes after its clock', () => {
  it('within the 4 h clock: one database load; after it: a second load', async () => {
    const kv = memKv();
    let loads = 0;
    const load = async () => { loads += 1; return [{ set_id: '10001' }]; };
    const t0 = 0;
    await cachedListWith(kv, 'all-store-prices', LIST_CLOCKS.priceList, load, t0);
    await cachedListWith(kv, 'all-store-prices', LIST_CLOCKS.priceList, load, t0 + HOUR_MS);
    await cachedListWith(kv, 'all-store-prices', LIST_CLOCKS.priceList, load, t0 + 3 * HOUR_MS);
    expect(loads).toBe(1);
    await cachedListWith(kv, 'all-store-prices', LIST_CLOCKS.priceList, load, t0 + LIST_CLOCKS.priceList);
    expect(loads).toBe(2);
  });
});

describe('the shared reads are in place (source checks)', () => {
  it('the /sets price list reads the shared copy, with no data-cache wrapper of its own', () => {
    const s = read('src/app/sets/page.tsx');
    expect(s).toContain("import { readStorePriceRows } from '@/lib/price-index';");
    expect(s).toContain('await readStorePriceRows()');
    expect(s).not.toContain("'sets-page-all-store-prices'");
  });

  it('the shared price copy loads with the price routes data-cache lifetime and throws through readAllRows', () => {
    const s = read('src/lib/store-price-copy.ts');
    expect(s).toContain('createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS })');
    expect(s).toContain('readAllRows<StorePriceCopyRow>');
    // one copy of the price list: the index holds it, under one key
    const index = readFileSync(resolve(process.cwd(), 'src/lib/price-index.ts'), 'utf8');
    expect(index).toContain("sharedCopyStamped<PriceListRow[]>('prices-all'");
    expect(s).not.toContain("cachedList('all-store-prices'");
  });

  it('the sitemap set list is a shared copy, and no read in it ignores its error', () => {
    const s = read('src/app/sitemap.ts');
    expect(s).toContain("cachedList('sitemap-sets', LIST_CLOCKS.sitemapSets, readSitemapSets)");
    expect(s).not.toMatch(/const \{ data \} = await supabase/);
  });

  it('deals is a shared copy on the 4 h clock', () => {
    const s = read('src/lib/fresh-deals.ts');
    expect(s).toContain("sharedCopyStamped<SetPriceSummary[]>(COPY_NAME, COPY_LIFE_SECONDS, loadDeals)");
    expect(s).toContain('const COPY_LIFE_SECONDS = LIST_CLOCKS.deals / 1000;');
    expect(read('src/app/deals/page.tsx')).toContain('await freshDeals()');
  });

  it('price drops: every read destructures and checks its error', () => {
    const s = read('src/app/lab/price-drops/page.tsx');
    expect(s).not.toMatch(/const \{ data \} = await supabase/);
    const reads = (s.match(/const \{ data, error \} = await supabase/g) ?? []).length;
    const checks = (s.match(/if \(error\) throw new Error\(error\.message\)/g) ?? []).length;
    // Current prices no longer come from a direct read (the shared price list throws on error); price_history and the set rows do.
    expect(reads).toBe(3);
    expect(checks).toBe(3);
  });

  it('the theme page set read names its columns (no select *)', () => {
    const s = read('src/lib/theme-page-data.ts');
    expect(s).not.toMatch(/from\('sets'\)\.select\('\*'\)/);
    expect(s).toContain("select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')");
  });

  it('the home guides are read into the home copy, which keeps only the reading time (no full text on the card)', () => {
    const s = read('src/lib/home-copy.ts');
    expect(s).toContain("reading_time: guideReadingTime(g.content)");
    expect(s).not.toMatch(/content: g\.content/);
  });
});
