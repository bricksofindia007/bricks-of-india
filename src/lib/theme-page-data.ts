import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds } from '@/lib/stores';
// The data behind one theme page: the sort and the page, read from the cached theme index, then the page's own rows.
// Shared by every theme route, so the four address shapes read the same way.
import { createServerClient } from '@/lib/supabase';
import { THEMES } from '@/lib/brand';
import { getPriceSummaries } from '@/lib/price-summary';
import { getThemeIndex } from '@/lib/theme-index';
import { fetchAllRows, resolveThemePage, sortThemeRows, type ThemeSort } from '@/lib/theme-paging';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';

export type ThemeView = {
  theme: { name: string; slug: string };
  sort: ThemeSort;
  total: number;
  page: number;
  pages: number;
  /** The sets on this page, in sort order, with prices and summaries. */
  sets: any[];
};

// The set rows of one theme page, shared for 4 hours on the price clock. The page's set numbers come from the theme index, so
// the copies are bounded by the themes, sorts and pages (a visitor cannot choose the set numbers).
const loadThemeSetRows = storedCache(async (pageNums: string[]) => {
  const { data, error } = await createServerClient().from('sets')
    .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
    .in('set_number', pageNums); // only the columns the set card and the list use
  if (error) throw new Error('theme read failed');
  return data ?? [];
}, ['theme_set_rows'], { revalidate: LIST_CLOCKS.priceList / 1000 });

// The store price rows of one theme page, shared for 4 hours on the price clock. A failed read throws, so nothing is stored.
const loadThemeStorePrices = storedCache(async (pageNums: string[]) => {
  const supabase = createServerClient();
  return fetchAllRows<any>((from, to) =>
    supabase
      .from('store_prices')
      .select('id, set_id, store_id, price_inr, in_stock, product_url, scraped_at')
      .in('set_id', pageNums)
      .order('id', { ascending: true })
      .range(from, to));
}, ['theme_store_prices'], { revalidate: LIST_CLOCKS.priceList / 1000 });

/**
 * One page of a theme in one sort order, or null when the theme is unknown or the page is past the last one.
 * A failed read throws (the route's error boundary shows the "temporarily unavailable" page).
 */
export async function loadThemeView(slug: string, sort: ThemeSort, page: number): Promise<ThemeView | null> {
  const theme = THEMES.find((t) => t.slug === slug);
  if (!theme) return null;

  const index = await getThemeIndex(theme.name, theme.slug);
  const sorted = sortThemeRows(index.rows, sort, (r) => index.bestPrice[r.set_number] ?? null);
  const paging = resolveThemePage(sorted.length, String(page));
  if (!paging.ok) return null;

  const pageNums = sorted.slice(paging.from, paging.to).map((r) => r.set_number);
  let sets: any[] = [];

  if (pageNums.length > 0) {
    const setRows = await loadThemeSetRows(pageNums); // throws on a failed read (the route's error boundary)
    const byNumber = new Map((setRows ?? []).map((s: any) => [s.set_number, s]));
    const ordered = pageNums.map((n) => byNumber.get(n)).filter(Boolean) as any[];

    // Prices for this page only. Without them the cards show no price (as before); the page itself still renders.
    const storePricesBySet = new Map<string, any[]>();
    const enabled = await enabledStoreIds();
    try {
      const storePrices = await loadThemeStorePrices(pageNums);
      for (const sp of keepEnabled(storePrices, enabled)) {
        if (!storePricesBySet.has(sp.set_id)) storePricesBySet.set(sp.set_id, []);
        storePricesBySet.get(sp.set_id)!.push({
          id: sp.id,
          price_inr: sp.price_inr,
          // PR-A: only an in-stock row can be the set's best price.
          is_active: sp.price_inr !== null && sp.in_stock,
          in_stock: sp.in_stock,
          scraped_at: sp.scraped_at,
          store_name: sp.store_id,
          buy_url: sp.product_url,
        });
      }
    } catch (err) {
      console.error('[theme] store_prices read failed:', (err as Error).message);
    }

    const summaries = await getPriceSummaries(null, pageNums);
    sets = ordered.map((s) => ({
      ...s,
      prices: storePricesBySet.get(s.set_number) ?? [],
      summary: summaries.get(s.set_number) ?? null,
    }));
  }

  return { theme: { name: theme.name, slug: theme.slug }, sort, total: sorted.length, page: paging.page, pages: paging.pages, sets };
}
