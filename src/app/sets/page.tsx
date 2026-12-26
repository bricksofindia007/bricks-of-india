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
import { SETS_PRICE_BANDS } from '@/lib/price-bands';
import { readStorePriceRows } from '@/lib/price-index';
import { rowsBySet as rowsOfSets } from '@/lib/set-price-rows';
import { orderSets, parseSetSort, SET_SORT_LABELS, SET_SORT_VALUES, type SetSort } from '@/lib/set-sort';
import { getThemeIndex } from '@/lib/theme-index';
import { THEMES as CURATED_THEMES } from '@/lib/brand';
import { isWithinPriceBound } from '@/lib/price-freshness';

export const metadata: Metadata = buildMetadata({
  title: 'All LEGO Sets in India',
  description: 'Browse every LEGO set available in India. Filter by theme, price, and availability. ' +
    'Compare prices across Toycra and LEGO.in.',
  path: '/sets',
});

const PAGE_SIZE = 48;

// The sort words are the shared ones (set-sort.ts). /sets has no "Oldest first" (that one is a theme page sort).
const SETS_SORT_OPTIONS: { value: SetSort; label: string }[] = SET_SORT_VALUES.map((v) => ({ value: v, label: SET_SORT_LABELS[v] }));

// The skeleton of every set: number, year, theme and pieces, newest first. Read in pages of 1,000 and cached hourly
// (the same clock as the price read), so a page view does not scan the table. The copy's name changed when pieces joined
// it (order 89, B5): the old copy has no pieces, so it is not read.
// CF-28: the skeleton is also one shared KV copy, refreshed every 6 h (kv-list-cache.ts). The in-memory copy above it
// stays as the second layer.
const getSetsDefaultOrder = storedCache(
  async () => cachedList('sets-order-pieces', LIST_CLOCKS.setsOrder, () => loadAllSetsOrder(createServerClient())),
  ['sets-default-order-pieces'],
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

// The set numbers a theme page lists (its own membership: the name match plus the mapped subthemes). Read from the cached
// theme index, so /sets with a theme shows the same sets as that theme's page (order 89, B5). A theme outside the curated
// list has no theme page, so the caller falls back to the exact theme name on the skeleton.
async function themeMembership(theme: string): Promise<Set<string> | null> {
  const curated = CURATED_THEMES.find((t) => t.name === theme);
  if (!curated) return null;
  const index = await getThemeIndex(curated.name, curated.slug);
  return new Set(index.rows.map((r) => r.set_number));
}

const getAllSetsStorePrices = async (): Promise<PriceRow[]> => {
  const enabled = await requireEnabledStoreIds();
  return keepEnabled((await readStorePriceRows()) as unknown as PriceRow[], enabled);
};

export default async function SetsPage(props: Props) {
  const searchParams = await props.searchParams;
  const pageNum     = Math.max(1, parseInt(searchParams.page || '1') || 1);
  const themeFilter = searchParams.theme || '';
  // Both spellings of the price sorts work (price-asc and price_asc); "Oldest first" is a theme sort only, so it reads as Newest here.
  const sortRead    = parseSetSort(searchParams.sort);
  const sortKey: SetSort = sortRead === 'oldest' ? 'newest' : sortRead;
  const instockOnly = searchParams.instock === '1';
  const priceBand   = PRICE_BANDS[searchParams.price || ''] ?? null;
  const from        = (pageNum - 1) * PAGE_SIZE;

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
  // A price past its bound (48 hours) counts as no price: the card, the sort and the price filter all agree (order 89, B4).
  for (const p of allPrices) {
    if (!p.in_stock || p.price_inr == null || !isWithinPriceBound(p.scraped_at)) continue;
    const ex = priceMap[p.set_id];
    if (!ex || p.price_inr < ex.price_inr) {
      priceMap[p.set_id] = {
        price_inr: p.price_inr, store_name: p.store_id,
        buy_url: p.product_url ?? null, in_stock: p.in_stock, scraped_at: p.scraped_at,
      };
    }
  }

  // ── 2. Resolve the page of sets ───────────────────────────────────────────
  // One order for every sort (set-sort.ts): priced sets first, unpriced last. Everything here comes from shared copies:
  // the set skeleton (hourly), the price list and the summaries (4 hours). No request reads the database for the order.
  const order = await getSetsDefaultOrder();
  const summaries = await getPriceSummaries(null, order.map((r) => r.set_number));

  // The theme's own membership (its page's list), or the exact theme name when the theme is not a curated one.
  // A theme outside the theme list has no sets, so nothing is listed for it.
  let scoped = order;
  if (themeFilter) {
    if (!themeKnown) {
      scoped = [];
    } else {
      const members = await themeMembership(themeFilter);
      scoped = members ? order.filter((r) => members.has(r.set_number)) : order.filter((r) => r.theme === themeFilter);
    }
  }

  const rows = scoped.map((r) => ({
    set_number: r.set_number,
    year: r.year,
    pieces: r.pieces,
    price: priceMap[r.set_number]?.price_inr ?? null,
    discount: summaries.get(r.set_number)?.discount_pct ?? null,
  }));

  // Price range and "In stock only" narrow the list to priced sets. Otherwise no set is dropped (B3).
  const filtered = rows.filter((r) =>
    (!instockOnly || r.price != null) &&
    (!priceBand || (r.price != null && r.price >= priceBand.min && r.price <= priceBand.max)),
  );
  const sorted = orderSets(filtered, sortKey);

  const total = sorted.length;
  const pageIds = sorted.slice(from, from + PAGE_SIZE).map((r) => r.set_number);
  let sets: any[] = [];
  if (pageIds.length > 0) {
    const data = await loadSetsByIds(pageIds);
    const byNum = new Map((data ?? []).map((s: any) => [s.set_number, s]));
    sets = pageIds.map((id) => byNum.get(id)).filter(Boolean);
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
        {/* Keyed on the address: the boxes always show what the address says, also after Back and Forward (B7). */}
        <AutoSubmitForm key={buildUrl(searchParams, {})} action="/sets" className="bg-gray-50 border border-border rounded-xl p-4 mb-6">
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
                {SETS_SORT_OPTIONS.map(o => (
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
