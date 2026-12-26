import { keepEnabled } from '@/lib/store-filter';
import { requireEnabledStoreIds } from '@/lib/stores';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import Link from 'next/link';
import { AutoSubmitForm } from '@/components/sets/AutoSubmitForm';
import Image from 'next/image';
import { storedCache } from '@/lib/no-storage-render';
import { createServerClient } from '@/lib/supabase';
import { loadAllSetsOrder } from '@/lib/sets-order';
import { cachedList, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { SetCard } from '@/components/sets/SetCard';
import { MASCOTS, THEMES } from '@/lib/brand'; // THEMES used as fallback only
import { JsonLd } from '@/components/JsonLd';
import { buildItemListSchema } from '@/lib/schemas';
import { getPriceSummaries } from '@/lib/price-summary';
import { orderSetsForDefault } from '@/lib/sets-default-order';
import { SETS_PRICE_BANDS } from '@/lib/price-bands';
import { readStorePriceRows } from '@/lib/price-index';
import { rowsBySet as rowsOfSets } from '@/lib/set-price-rows';

export const metadata: Metadata = buildMetadata({
  title: 'All LEGO Sets in India',
  description: 'Browse every LEGO set available in India. Filter by theme, price, and availability. ' +
    'Compare prices across Toycra and LEGO.in.',
  path: '/sets',
});

const PAGE_SIZE = 48;

type SortKey = 'newest' | 'price_asc' | 'price_desc' | 'pieces';

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest',     label: 'Newest' },
  { value: 'price_asc',  label: 'Price: Low → High' },
  { value: 'price_desc', label: 'Price: High → Low' },
  { value: 'pieces',     label: 'Most Pieces' },
];

const SORT_ALIASES: Record<string, SortKey> = { 'price-asc': 'price_asc', 'price-desc': 'price_desc' };

// The default order's skeleton: every set's number, year and theme, newest first. Read in pages of 1,000 and cached
// hourly (the same clock as the price read), so a page view does not scan the table.
// CF-28: the skeleton is also one shared KV copy, refreshed every 6 h (kv-list-cache.ts). The in-memory copy above it
// stays as the second layer.
const getSetsDefaultOrder = storedCache(
  async () => cachedList('sets-order', LIST_CLOCKS.setsOrder, () => loadAllSetsOrder(createServerClient())),
  ['sets-default-order'],
  { revalidate: READ_REVALIDATE_SECONDS },
);

const PRICE_BANDS = SETS_PRICE_BANDS; // #381: defined in src/lib/price-bands.ts (label/bound test)

type SearchParams = {
  page?:    string;
  theme?:   string;
  sort?:    string;
  instock?: string;
  price?:   string;
};

interface Props {
  searchParams: Promise<SearchParams>;
}

function buildUrl(
  base: SearchParams,
  override: Partial<SearchParams>,
): string {
  const merged = { ...base, ...override };
  const p = new URLSearchParams();
  if (merged.theme)                p.set('theme',   merged.theme);
  if (merged.sort && merged.sort !== 'newest') p.set('sort', merged.sort);
  if (merged.instock === '1')      p.set('instock', '1');
  if (merged.price)                p.set('price',   merged.price);
  if (merged.page && merged.page !== '1') p.set('page', merged.page);
  const qs = p.toString();
  return qs ? `/sets?${qs}` : '/sets';
}

// Netlify credit audit (2026-08-29): this ran a full paginated scan of
// store_prices (every row, every store) on EVERY /sets request regardless
// of which filters were active — filters only ever sort/slice the
// already-fully-fetched priceMap afterward (isPriceMode branch below), and
// the no-filter path never touched allPrices for its own query but still
// paid to fetch it for the per-card best-price badges. Same root pattern
// as the already-fixed /lab/price-drops bug (2026-08-15, see that file's
// comment) — the fetch is decoupled from searchParams and cached here.
// Revalidate matches store_prices' real write cadence: scrape-prices.yml's
// `0 */6 * * *` cron — same real cadence already derived for
// /lab/price-drops, not copied from /deals's unrelated 6h value.
type PriceRow = {
  set_id: string; price_inr: number;
  in_stock: boolean; store_id: string; product_url: string | null; scraped_at: string;
  compare_at_price_inr?: number | null;
};
// the whole price list is one shared KV copy (LIST_CLOCKS.priceList, 4 h: the 48-hour bound on a shown price, see
// price-freshness.ts). The enabled-store filter runs on every read. A failed read throws, so a partial list is never stored.
// The theme names for the dropdown: one shared copy for 24 hours (the list changes when a set is added).
const loadDistinctThemes = storedCache(async () => {
  const { data, error } = await createServerClient().rpc('get_distinct_themes');
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown[];
}, ['distinct_themes'], { revalidate: ARTICLE_COPY_SECONDS });

// The rows of one page of sets, by set number: shared for 4 hours on the price clock. The ids come from the cached order,
// so the copies are bounded by the sort, theme and page, not by what a visitor types.
const loadSetsByIds = storedCache(async (ids: string[]) => {
  const { data, error } = await createServerClient()
    .from('sets')
    .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
    .in('set_number', ids);
  if (error) throw new Error(error.message);
  return data ?? [];
}, ['sets_by_ids'], { revalidate: ARTICLE_COPY_SECONDS }); // set rows hold no price: 24 h

// The set numbers of one theme: shared for 4 hours on the price clock. Only called for a theme in the theme list.
async function fetchThemeSetNumbers(theme: string): Promise<string[]> {
  const supabase = createServerClient();
  const nums: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('sets').select('set_number').eq('theme', theme).range(offset, offset + 999);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    for (const r of data as { set_number: string }[]) nums.push(r.set_number);
    if (data.length < 1000) break;
  }
  return nums;
}
// The set numbers of one theme: shared for 24 hours (set membership, no prices).
const loadThemeSetNumbers = storedCache(fetchThemeSetNumbers, ['theme_set_numbers'], { revalidate: ARTICLE_COPY_SECONDS });

// One page of sets, sorted by pieces or by year then set number, with the total: shared for 4 hours, and kept only when the
// page has rows (a page past the end is read each time, not kept).
async function fetchSetsSortedPage(theme: string, byPieces: boolean, from: number): Promise<{ data: any[]; count: number }> {
    const supabase = createServerClient();
    let q = supabase.from('sets').select(
      'id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified',
      { count: 'exact' },
    );
    if (theme) q = q.eq('theme', theme);
    q = byPieces
      ? q.order('pieces', { ascending: false, nullsFirst: false })
      : q.order('year', { ascending: false }).order('set_number', { ascending: false });
    const { data, count, error } = await q.range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    return { data: data ?? [], count: count ?? 0 };
}
// One page of sets (no prices in it): shared for 24 hours, and kept only when the page has rows.
const loadSetsSortedPage = storedCache(
  fetchSetsSortedPage,
  ['sets_sorted_page'],
  { revalidate: ARTICLE_COPY_SECONDS },
  (v) => (v.data.length > 0 ? ARTICLE_COPY_SECONDS : 0),
);

const getAllSetsStorePrices = async (): Promise<PriceRow[]> => {
  const enabled = await requireEnabledStoreIds();
  return keepEnabled((await readStorePriceRows()) as unknown as PriceRow[], enabled);
};

export default async function SetsPage(props: Props) {
  const searchParams = await props.searchParams;
  const pageNum     = Math.max(1, parseInt(searchParams.page || '1') || 1);
  const themeFilter = searchParams.theme || '';
  // The theme pages spell the price sorts with hyphens (price-asc); accept those here too.
  const sortKey     = (SORT_ALIASES[searchParams.sort || ''] ?? (searchParams.sort || 'newest')) as SortKey;
  const instockOnly = searchParams.instock === '1';
  const priceBand   = PRICE_BANDS[searchParams.price || ''] ?? null;
  const from        = (pageNum - 1) * PAGE_SIZE;

  const isPriceMode =
    instockOnly || !!priceBand || sortKey === 'price_asc' || sortKey === 'price_desc';

  // ── 0. Distinct themes for dropdown (RPC, fallback to curated list) ───────
  // When the theme list cannot be read, the theme counts as known and nothing is stored for it (the reads run directly).
  let themes: string[] = [];
  let themesFailed = false;
  try {
    const data = await loadDistinctThemes(); // one shared copy for 24 hours; throws on a failed read
    themes = (data as { theme: string }[]).map(r => r.theme).filter(Boolean);
    if (themes.length === 0) throw new Error('RPC returned empty list');
  } catch {
    themesFailed = true;
    themes = THEMES.map(t => t.name);
  }

  const themeKnown = !themeFilter || themesFailed || themes.includes(themeFilter);

  // ── 1. All store_prices (filtering + card display) ────────────────────────
  const allPrices = await getAllSetsStorePrices();

  // Every store row of each set, from the same list (no second read): each card gets its own rows for the code line.
  const rowsBySet = rowsOfSets(allPrices);

  // Best-price map: one row per set, cheapest IN-STOCK row only (PR-A). A
  // sold-out listing's price is not shown as the set's price; such sets
  // fall back to the MRP line on the card.
  const priceMap: Record<string, {
    price_inr: number; store_name: string; buy_url: string | null; in_stock: boolean; scraped_at: string;
  }> = {};
  for (const p of allPrices) {
    if (!p.in_stock || p.price_inr == null) continue;
    const ex = priceMap[p.set_id];
    if (!ex || p.price_inr < ex.price_inr) {
      priceMap[p.set_id] = {
        price_inr: p.price_inr, store_name: p.store_id,
        buy_url: p.product_url ?? null, in_stock: p.in_stock, scraped_at: p.scraped_at,
      };
    }
  }

  // ── 2. Resolve the page of sets ───────────────────────────────────────────
  let sets: any[] = [];
  let total = 0;

  if (isPriceMode) {
    // Work from the price side: filter → sort → paginate IDs → fetch sets
    let entries = Object.entries(priceMap);
    if (instockOnly) entries = entries.filter(([, v]) => v.in_stock);
    if (priceBand)   entries = entries.filter(
      ([, v]) => v.price_inr >= priceBand.min && v.price_inr <= priceBand.max
    );
    if (sortKey === 'price_asc')  entries.sort((a, b) => a[1].price_inr - b[1].price_inr);
    if (sortKey === 'price_desc') entries.sort((a, b) => b[1].price_inr - a[1].price_inr);

    let allIds = entries.map(([id]) => id);

    // Intersect with theme if active
    if (themeFilter && allIds.length > 0) {
      // A theme outside the theme list has no sets, so it is not read.
      const themeNums = new Set<string>(themeKnown ? await (themesFailed ? fetchThemeSetNumbers(themeFilter) : loadThemeSetNumbers(themeFilter)) : []);
      allIds = allIds.filter(id => themeNums.has(id));
    }

    total = allIds.length;
    const pageIds = allIds.slice(from, from + PAGE_SIZE);

    if (pageIds.length > 0) {
      const data = await loadSetsByIds(pageIds);
      const byNum = new Map((data ?? []).map((s: any) => [s.set_number, s]));
      sets = pageIds.map(id => byNum.get(id)).filter(Boolean);
    }

  } else if (sortKey === 'newest') {
    // Default order: sets with an in-stock price first (newest first within each group), so page 1 is not only
    // unpriced sets. The order comes from the hourly cache; this request only slices it.
    const order = await getSetsDefaultOrder();
    const ids = orderSetsForDefault(order, (n) => !!priceMap[n], themeFilter);
    total = ids.length;
    const pageIds = ids.slice(from, from + PAGE_SIZE);
    if (pageIds.length > 0) {
      const data = await loadSetsByIds(pageIds);
      const byNum = new Map((data ?? []).map((x: any) => [x.set_number, x]));
      sets = pageIds.map((id) => byNum.get(id)).filter(Boolean);
    }

  } else {
    // DB sort: pieces (or an unknown value) — Supabase handles ordering and pagination
    // A theme outside the theme list has no sets, so it is not read. Sorted by pieces, or by year then set number.
    const sortedPage = themeKnown
      ? await (themesFailed ? fetchSetsSortedPage(themeFilter, sortKey === 'pieces', from) : loadSetsSortedPage(themeFilter, sortKey === 'pieces', from))
      : { data: [], count: 0 };
    sets  = sortedPage.data;
    total = sortedPage.count;
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);

  const listItems = sets.map((s: any) => ({
    name: s.name, set_number: s.set_number,
    image_url: s.image_url, bestPrice: priceMap[s.set_number] ?? null,
  }));

  const activeFilters = [
    themeFilter,
    instockOnly ? '1' : '',
    searchParams.price || '',
    sortKey !== 'newest' ? sortKey : '',
  ].filter(Boolean).length;

  const summaries = await getPriceSummaries(null, sets.map((x: any) => x.set_number));

  return (
    <div className="bg-white min-h-screen">
      <JsonLd data={buildItemListSchema('LEGO Sets — Bricks of India', total, listItems, from + 1)} />

      {/* ── Header ── */}
      <div className="bg-dark py-10 px-4">
        <div className="max-w-site mx-auto flex flex-col md:flex-row items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-primary text-5xl mb-2">All LEGO sets</h1>
            <p className="text-gray-300 font-body">
              {themeFilter ? `${themeFilter} · ` : ''}
              {total.toLocaleString()} sets{instockOnly ? ' in stock' : ''}
            </p>
          </div>
          <Image
            src={MASCOTS.blue.pointing}
            alt="Browse LEGO sets"
            width={150}
            height={150}
            className="object-contain hidden md:block"
          />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-6">

        {/* ── Filter bar ── */}
        <AutoSubmitForm action="/sets" className="bg-gray-50 border border-border rounded-xl p-4 mb-6">
          <div className="flex flex-wrap gap-3 items-end">

            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-gray-500 tracking-wide">Theme</label>
              <select
                aria-label="Filter by theme"
                name="theme"
                defaultValue={themeFilter}
                className="border border-border rounded-lg px-3 py-2 text-sm bg-white font-body min-w-[150px]"
              >
                <option value="">All Themes</option>
                {themes.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-gray-500 tracking-wide">Sort by</label>
              <select
                aria-label="Sort by"
                name="sort"
                defaultValue={sortKey}
                className="border border-border rounded-lg px-3 py-2 text-sm bg-white font-body min-w-[170px]"
              >
                {SORT_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-gray-500 tracking-wide">Price</label>
              <select
                aria-label="Filter by price"
                name="price"
                defaultValue={searchParams.price || ''}
                className="border border-border rounded-lg px-3 py-2 text-sm bg-white font-body min-w-[160px]"
              >
                <option value="">Any Price</option>
                {Object.entries(PRICE_BANDS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-gray-500 tracking-wide">Stock</label>
              <label className="flex items-center gap-2 border border-border rounded-lg px-3 bg-white cursor-pointer text-sm font-body h-[38px]">
                <input
                  type="checkbox"
                  name="instock"
                  value="1"
                  defaultChecked={instockOnly}
                  className="accent-[#F7A800] w-4 h-4"
                />
                In stock only
              </label>
            </div>

            <div className="flex gap-2 items-end">
              <noscript>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#F7A800] text-[#0F2D6B] font-bold rounded-lg text-sm hover:brightness-95 transition-all"
                >
                  Apply
                </button>
              </noscript>
              {activeFilters > 0 && (
                <Link
                  href="/sets"
                  className="px-4 py-2 border border-border rounded-lg text-sm text-gray-500 hover:bg-gray-100 transition-colors font-body"
                >
                  Clear{activeFilters > 1 ? ` (${activeFilters})` : ''}
                </Link>
              )}
            </div>
          </div>
        </AutoSubmitForm>

        {/* ── Results summary ── */}
        <p className="text-sm text-gray-500 mb-4">
          {sets.length === 0
            ? 'No sets match your filters.'
            : `Showing ${from + 1}–${Math.min(from + sets.length, total)} of ${total.toLocaleString()} sets`}
          {totalPages > 1 && ` · Page ${pageNum} of ${totalPages}`}
        </p>

        {/* ── Grid ── */}
        {sets.length === 0 ? (
          <div className="text-center py-20">
            <p className="font-heading text-dark text-3xl mb-2">No sets found</p>
            <p className="text-gray-400 font-body mb-4">Try loosening your filters.</p>
            <Link
              href="/sets"
              className="inline-block px-6 py-2 bg-dark text-white font-bold rounded-lg text-sm"
            >
              Clear all filters
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {sets.map((set: any) => (
              <SetCard
                key={set.id}
                set={{ ...set, prices: rowsBySet.get(set.set_number) ?? [] }}
                bestPrice={priceMap[set.set_number] ?? null}
                priceCount={priceMap[set.set_number] ? 1 : 0}
                summary={summaries.get(set.set_number)}
              />
            ))}
          </div>
        )}

        {/* ── Pagination ── */}
        {totalPages > 1 && (
          <div className="flex justify-center items-center gap-2 mt-10 flex-wrap">
            {pageNum > 1 && (
              <Link
                href={buildUrl(searchParams, { page: String(pageNum - 1) })}
                className="px-4 py-2 border-2 border-dark rounded-lg font-bold hover:bg-dark hover:text-white transition-colors text-sm"
              >
                ← Prev
              </Link>
            )}

            {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
              const n =
                totalPages <= 7          ? i + 1 :
                pageNum   <= 4           ? i + 1 :
                pageNum   >= totalPages - 3 ? totalPages - 6 + i :
                                           pageNum - 3 + i;
              return (
                <Link
                  key={n}
                  href={buildUrl(searchParams, { page: String(n) })}
                  className={`px-4 py-2 border-2 rounded-lg font-bold text-sm transition-colors ${
                    n === pageNum
                      ? 'border-[#F7A800] bg-[#F7A800] text-[#0F2D6B]'
                      : 'border-dark hover:bg-dark hover:text-white'
                  }`}
                >
                  {n}
                </Link>
              );
            })}

            {pageNum < totalPages && (
              <Link
                href={buildUrl(searchParams, { page: String(pageNum + 1) })}
                className="px-4 py-2 border-2 border-dark rounded-lg font-bold hover:bg-dark hover:text-white transition-colors text-sm"
              >
                Next →
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="max-w-site mx-auto px-4 pb-8">
        <p className="text-xs text-gray-400 text-center border-t border-border pt-4">
          Always check the final price on the store&apos;s website before you buy.
          before purchase. LEGO® is a trademark of The LEGO Group which does not sponsor or
          endorse this site.
        </p>
      </div>
    </div>
  );
}
