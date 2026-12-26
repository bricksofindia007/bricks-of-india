import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds } from '@/lib/stores';
// The data behind one theme page: the sort and the page, read from the cached theme index, then the page's own rows.
// Shared by every theme route, so the four address shapes read the same way.
import { createServerClient } from '@/lib/supabase';
import { THEMES } from '@/lib/brand';
import { cardPrice, getPriceSummaries } from '@/lib/price-summary';
import { getThemeIndex } from '@/lib/theme-index';
import { resolveThemePage, sortThemeRows, type ThemeSort } from '@/lib/theme-paging';
import { readPriceIndex } from '@/lib/price-index';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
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

// The set rows of one theme page (no price in them), shared for 24 hours. The page's set numbers come from the theme index, so
// the copies are bounded by the themes, sorts and pages (a visitor cannot choose the set numbers).
const loadThemeSetRows = storedCache(async (pageNums: string[]) => {
  const { data, error } = await createServerClient().from('sets')
    .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
    .in('set_number', pageNums); // only the columns the set card and the list use
  if (error) throw new Error('theme read failed');
  return data ?? [];
}, ['theme_set_rows'], { revalidate: ARTICLE_COPY_SECONDS });

/**
 * One page of a theme in one sort order, or null when the theme is unknown or the page is past the last one.
 * A failed read throws (the route's error boundary shows the "temporarily unavailable" page).
 */
export async function loadThemeView(slug: string, sort: ThemeSort, page: number): Promise<ThemeView | null> {
  const theme = THEMES.find((t) => t.slug === slug);
  if (!theme) return null;

  const index = await getThemeIndex(theme.name, theme.slug);
  // The discount each set's card shows, from the shared summaries (a read failure gives none, never an error page).
  const summaries = await getPriceSummaries(null, index.rows.map((r) => r.set_number));
  // The card's own price, discount and MRP (the same numbers the grid shows), so the sort and the card agree.
  const sorted = sortThemeRows(
    index.rows,
    sort,
    (r) => cardPrice(summaries.get(r.set_number)),
    (r) => (cardPrice(summaries.get(r.set_number)) != null ? summaries.get(r.set_number)?.discount_pct ?? null : null),
    (r) => summaries.get(r.set_number)?.anchor_mrp_inr ?? null,
  );
  const paging = resolveThemePage(sorted.length, String(page));
  if (!paging.ok) return null;

  const pageNums = sorted.slice(paging.from, paging.to).map((r) => r.set_number);
  let sets: any[] = [];

  if (pageNums.length > 0) {
    const setRows = await loadThemeSetRows(pageNums); // throws on a failed read (the route's error boundary)
    const byNumber = new Map((setRows ?? []).map((s: any) => [s.set_number, s]));
    const ordered = pageNums.map((n) => byNumber.get(n)).filter(Boolean) as any[];

    // Prices for this page only, from the one shared price list (by set number). A failed read throws: the page then shows its
    // error, never "no price".
    const storePricesBySet = new Map<string, any[]>();
    const enabled = await enabledStoreIds();
    const priceIdx = await readPriceIndex();
    for (const sp of keepEnabled(pageNums.flatMap((n) => priceIdx.bySet.get(n) ?? []), enabled)) {
      if (!storePricesBySet.has(sp.set_id)) storePricesBySet.set(sp.set_id, []);
      storePricesBySet.get(sp.set_id)!.push({
        id: sp.id,
        price_inr: sp.price_inr,
        // PR-A: only an in-stock row can be the set's best price.
        is_active: sp.price_inr !== null && sp.in_stock,
        in_stock: sp.in_stock,
        scraped_at: sp.scraped_at,
        store_name: sp.store_id,
        store_id: sp.store_id,
        compare_at_price_inr: sp.compare_at_price_inr ?? null,
        buy_url: sp.product_url,
      });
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
