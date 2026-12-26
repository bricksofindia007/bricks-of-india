import { loadCardsFor, loadSetSearchList, matchSets } from '@/lib/compare-sets';
import { readPriceIndex, inStockPriceRows } from '@/lib/price-index';
import { keepEnabled } from '@/lib/store-filter';
import { cheapestFreshPrices, orderCheapestFirst } from '@/lib/compare-order';
import { enabledStoreIds } from '@/lib/stores';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import Image from 'next/image';
import Link from 'next/link';
import { searchSets } from '@/lib/rebrickable';
import { SetCard } from '@/components/sets/SetCard';
import { SearchBar } from '@/components/ui/SearchBar';
import { MASCOTS, THEMES, PRICE_RANGES } from '@/lib/brand';
import { getPriceSummaries } from '@/lib/price-summary';
import { getStores, storeLabels } from '@/lib/stores';
import { mergeRebrickableHits, mergedTotal, stripVariantSuffix } from '@/lib/search-merge';
import { orderSets, parseSetSort, SET_SORT_LABELS, SET_SORT_VALUES, type SetSort } from '@/lib/set-sort';
import { getSetsSkeleton } from '@/lib/sets-skeleton';
import { AutoSubmitForm } from '@/components/sets/AutoSubmitForm';
import type { SearchRow } from '@/lib/compare-sets';

export const metadata: Metadata = buildMetadata({
  title: 'Compare LEGO Prices in India',
  description: 'Compare LEGO set prices across Toycra and LEGO.in. Find the best deal in India.',
  path: '/compare',
});

const PAGE_SIZE = 24;

type SearchParams = { q?: string; theme?: string; price?: string; page?: string; noPrice?: string; sort?: string; instock?: string };

interface Props {
  searchParams: Promise<SearchParams>;
}

function buildUrl(current: SearchParams, overrides: Partial<SearchParams>): string {
  const params = new URLSearchParams();
  const merged = { ...current, ...overrides };
  if (merged.q)                           params.set('q',       merged.q);
  if (merged.theme)                       params.set('theme',   merged.theme);
  if (merged.price)                       params.set('price',   merged.price);
  if (merged.noPrice === '1')             params.set('noPrice', '1');
  if (merged.sort && merged.sort !== 'best') params.set('sort', merged.sort);
  if (merged.instock === '1')             params.set('instock', '1');
  if (merged.page && merged.page !== '1') params.set('page',    merged.page);
  const qs = params.toString();
  return qs ? `/compare?${qs}` : '/compare';
}


// Cheapest first (the compare page's order as it has always been) unless a sort is chosen. The shared sort rule (set-sort.ts)
// takes the cheapest fresh price, the summary discount and the skeleton's pieces: nothing here reads the database.
async function orderForCompare(
  matched: SearchRow[],
  cheapest: ReadonlyMap<string, number>,
  sort: SetSort | 'best',
  instockOnly: boolean,
): Promise<SearchRow[]> {
  const kept = instockOnly ? matched.filter((r) => cheapest.has(r.n)) : matched;
  if (sort === 'best') return orderCheapestFirst(kept, cheapest);
  const pieces = new Map((await getSetsSkeleton()).map((s) => [s.set_number, s.pieces]));
  const summaries = await getPriceSummaries(null, kept.map((r) => r.n));
  return orderSets(
    kept.map((r) => ({
      set_number: r.n,
      year: r.y || null,
      pieces: pieces.get(r.n) ?? null,
      price: cheapest.get(r.n) ?? null,
      discount: summaries.get(r.n)?.discount_pct ?? null,
      row: r,
    })),
    sort,
  ).map((x) => x.row);
}

export default async function ComparePage(props: Props) {
  const searchParams = await props.searchParams;
  const q              = (searchParams.q ?? '').trim();
  const themeFilter    = searchParams.theme ?? '';
  const priceFilter    = searchParams.price ?? '';
  const includeNoPrice = searchParams.noPrice === '1';
  const sortRaw        = searchParams.sort ?? '';
  const sortKey: SetSort | 'best' = sortRaw && sortRaw !== 'best' ? (parseSetSort(sortRaw) === 'oldest' ? 'newest' : parseSetSort(sortRaw)) : 'best';
  const instockOnly    = searchParams.instock === '1';
  const page           = Math.max(1, parseInt(searchParams.page ?? '1'));
  const from           = (page - 1) * PAGE_SIZE;
  const to             = from + PAGE_SIZE - 1;

  let sets: any[]      = [];
  let total            = 0;
  let usedRebrickable  = false;

  const enabled = await enabledStoreIds();

  // ── Rebrickable-first for plain-text search (no theme/price filter) ──────────
  // A chosen sort or the stock box works from the shared lists, so the search keeps to them (Rebrickable only for the default).
  const useRebrickable = !!q && !themeFilter && !priceFilter && sortKey === 'best' && !instockOnly;

  if (useRebrickable) {
    try {
      const rbResult = await searchSets(q, page, PAGE_SIZE);
      if (rbResult.results.length > 0) {
        const setNumbers = rbResult.results.map((s) => stripVariantSuffix(s.set_num));
        const supabaseSets = await loadCardsFor(setNumbers);

        const supabaseMap = new Map<string, any>(
          supabaseSets.map((x) => [x.set_number, x]),
        );

        // Variants of one set (the same number once the suffix is cut) are one entry; see lib/search-merge.ts.
        const merged = mergeRebrickableHits(rbResult.results, new Map(supabaseSets.map((x) => [x.set_number, x])));
        sets = merged.map((m) => {
          const sn  = m.set_number;
          const sup = supabaseMap.get(sn);
          return {
            id:             sup?.id ?? m.rebrickable_id,
            set_number:     sn,
            rebrickable_id: m.rebrickable_id,
            name:           m.name,
            year:           m.year,
            theme:          sup?.theme ?? '',
            subtheme:       sup?.subtheme ?? null,
            pieces:         m.pieces,
            minifigs:       sup?.minifigs ?? null,
            image_url:      m.image_url,
            description:    null,
            age_range:      sup?.age_range ?? null,
            lego_mrp_inr:   sup?.lego_mrp_inr ?? null,
            created_at:     '',
            updated_at:     '',
          };
        });
        total           = mergedTotal(rbResult.count, rbResult.results.length, merged.length);
        usedRebrickable = true;
      }
    } catch (err) {
      console.error('[Compare] Rebrickable search error — falling back to Supabase:', err);
    }
  }

  // priceMap hoisted so price-filter path can seed it before the secondary query
  const priceMap: Record<string, { price_inr: number; store_name: string; buy_url: string | null; in_stock: boolean; scraped_at: string }> = {};

  // ── Supabase path ────────────────────────────────────────────────────────────
  // The search reads the shared list of set names, themes and years in memory; the page's own rows are read by set number.
  if (!usedRebrickable) {
    const list = await loadSetSearchList();
    if (priceFilter) {
      // When price filter is active: the in-stock prices in the range come from the shared price list, not the sets.
      const range = PRICE_RANGES.find((r) => r.label === priceFilter);
      if (range) {
        const inRange = (await inStockPriceRows()).filter((row) =>
          row.price_inr != null && row.price_inr >= range.min && (range.max === Infinity || row.price_inr <= range.max));

        // Build tempMap from in-range results
        const tempMap: Record<string, { price_inr: number; store_name: string; buy_url: string | null; in_stock: boolean; scraped_at: string }> = {};
        for (const row of keepEnabled(inRange, enabled)) {
          const existing = tempMap[row.set_id];
          if (!existing || (row.price_inr as number) < existing.price_inr) {
            tempMap[row.set_id] = {
              price_inr: row.price_inr as number,
              store_name: row.store_id,
              buy_url: row.product_url ?? null,
              in_stock: row.in_stock,
              scraped_at: row.scraped_at,
            };
          }
        }

        const matched = matchSets(list, { q, theme: themeFilter, numbers: new Set(Object.keys(tempMap)) });
        // Cheapest first across every match, with the price range's own prices.
        const ordered = await orderForCompare(matched, new Map(Object.entries(tempMap).map(([k, v]) => [k, v.price_inr])), sortKey, instockOnly);
        total = ordered.length;
        sets = await loadCardsFor(ordered.slice(from, to + 1).map((r) => r.n));

        // Seed priceMap with in-range prices; the store prices below may update with cheaper rows
        Object.assign(priceMap, tempMap);
      }
    } else {
      // No price filter — standard path
      // Cheapest first across every match: one shared price list, fresh in-stock rows only.
      const matched = matchSets(list, { q, theme: themeFilter });
      const cheapest = cheapestFreshPrices(keepEnabled(await inStockPriceRows(), enabled));
      const ordered = await orderForCompare(matched, cheapest, sortKey, instockOnly);
      total = ordered.length;
      sets = await loadCardsFor(ordered.slice(from, to + 1).map((r) => r.n));
    }
  }

  // ── Live store prices for the resolved set list ───────────────────────────
  const setNumbers = sets.map((s: any) => s.set_number);
  const idx = await readPriceIndex();
  const storePrices = setNumbers.flatMap((n: string) => idx.bySet.get(n) ?? []);

  // Merge store prices into priceMap (cheapest IN-STOCK price wins across all stores)
  for (const row of keepEnabled(storePrices, enabled)) {
    if (!row.in_stock) continue;
    const existing = priceMap[row.set_id];
    if (!existing || (row.price_inr as number) < existing.price_inr) {
      priceMap[row.set_id] = {
        price_inr: row.price_inr as number,
        store_name: row.store_id,
        buy_url: row.product_url ?? null,
        in_stock: row.in_stock,
        scraped_at: row.scraped_at,
      };
    }
  }

  const summaries = await getPriceSummaries(null, setNumbers);
  // Registry display names for the store ids in the card links (never typed here).
  const compareStoreNames = storeLabels(await getStores());

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="bg-white min-h-screen">
      {/* Header */}
      <div className="bg-dark py-10 px-4">
        <div className="max-w-site mx-auto">
          <div className="flex flex-col md:flex-row items-center gap-6">
            <div className="flex-1">
              <h1 className="font-heading text-primary text-5xl mb-2">
                Compare LEGO prices in India
              </h1>
              <p className="text-gray-300 font-body">
                {total > 0
                  ? (usedRebrickable ? `${total.toLocaleString()} sets.` : `${total.toLocaleString()} sets${sortKey === 'best' ? '. Cheapest first.' : '.'}`)
                  : 'Search LEGO sets across multiple websites.'}
              </p>
            </div>
            <Image
              src={MASCOTS.blue.pointing}
              alt="Find best price"
              width={150}
              height={150}
              className="object-contain"
            />
          </div>
          <div className="mt-6 max-w-2xl">
            <SearchBar pageType="compare" size="lg" initialValue={q} placeholder="Search by set name or number... go on then." />
          </div>
        </div>
      </div>


      <div className="max-w-site mx-auto px-4 py-8">
        {/* ── Theme filters ─────────────────────────────────────────────── */}
        <div className="flex flex-wrap gap-2 items-center mb-4">
          <span className="text-sm font-bold text-dark">Theme:</span>
          <Link
            href={buildUrl(searchParams, { theme: undefined, page: undefined })}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
              !themeFilter ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'
            }`}
          >
            All
          </Link>
          {THEMES.map((t) => (
            <Link
              key={t.slug}
              href={buildUrl(searchParams, {
                theme: themeFilter === t.name ? undefined : t.name,
                page: undefined,
              })}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
                themeFilter === t.name
                  ? 'bg-dark text-white border-dark'
                  : 'bg-white text-dark border-border hover:border-dark'
              }`}
            >
              {t.emoji} {t.name}
            </Link>
          ))}
        </div>

        {/* ── Price filters ─────────────────────────────────────────────── */}
        <div className="flex flex-wrap gap-2 items-center mb-8">
          <span className="text-sm font-bold text-dark">Price:</span>
          <Link
            href={buildUrl(searchParams, { price: undefined, noPrice: undefined, page: undefined })}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
              !priceFilter ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'
            }`}
          >
            Any
          </Link>
          {PRICE_RANGES.map((r) => (
            <Link
              key={r.label}
              href={buildUrl(searchParams, {
                price: priceFilter === r.label ? undefined : r.label,
                page: undefined,
              })}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
                priceFilter === r.label
                  ? 'bg-dark text-white border-dark'
                  : 'bg-white text-dark border-border hover:border-dark'
              }`}
            >
              {r.label}
            </Link>
          ))}
          {priceFilter && (
            <Link
              href={buildUrl(searchParams, {
                noPrice: includeNoPrice ? undefined : '1',
                page: undefined,
              })}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-colors ${
                includeNoPrice
                  ? 'bg-dark text-white border-dark'
                  : 'bg-white text-dark border-border hover:border-dark'
              }`}
            >
              {includeNoPrice ? '+ unpriced' : 'Include unpriced'}
            </Link>
          )}
        </div>

        {/* ── Sort and stock: the shared bar's words. Cheapest first is the default; Best match once a search is made. ── */}
        <AutoSubmitForm key={buildUrl(searchParams, {})} action="/compare" className="flex flex-wrap gap-3 items-end mb-8">
          {q && <input type="hidden" name="q" value={q} />}
          {themeFilter && <input type="hidden" name="theme" value={themeFilter} />}
          {priceFilter && <input type="hidden" name="price" value={priceFilter} />}
          {includeNoPrice && <input type="hidden" name="noPrice" value="1" />}
          <div className="flex flex-col gap-1">
            <label htmlFor="compare-sort" className="text-xs font-bold text-gray-500 tracking-wide">Sort by</label>
            <select id="compare-sort" name="sort" defaultValue={sortRaw || 'best'} className="border border-border rounded-lg px-3 py-2 text-sm bg-white font-body min-w-[170px]">
              <option value="best">{q ? 'Best match' : SET_SORT_LABELS.price_asc}</option>
              {SET_SORT_VALUES.filter((v) => q || v !== 'price_asc').map((v) => (
                <option key={v} value={v}>{SET_SORT_LABELS[v]}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 border border-border rounded-lg px-3 bg-white cursor-pointer text-sm font-body h-[38px]">
            <input type="checkbox" name="instock" value="1" defaultChecked={instockOnly} className="accent-[#F7A800] w-4 h-4" />
            In stock only
          </label>
          <noscript>
            <button type="submit" className="px-5 py-2 bg-[#F7A800] text-[#0F2D6B] font-bold rounded-lg text-sm">Apply</button>
          </noscript>
        </AutoSubmitForm>

        {/* ── Results ───────────────────────────────────────────────────── */}
        {sets.length === 0 ? (
          <div className="text-center py-20">
            <Image
              src={MASCOTS.blue.confused}
              alt="No results"
              width={150}
              height={150}
              className="mx-auto mb-4 object-contain"
            />
            <h2 className="font-heading text-dark text-3xl mb-2">
              {q || themeFilter || priceFilter ? 'NOTHING FOUND' : 'NO SETS TRACKED YET'}
            </h2>
            <p className="text-gray-400 font-body">
              {q || themeFilter || priceFilter
                ? 'Try a different search or filter.'
                : 'Set inventory is updated regularly. Check back shortly.'}
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-gray-500">
                Showing {from + 1}–{Math.min(to + 1, total)} of {total.toLocaleString()} sets
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {sets.map((set: any, index: number) => {
                const bestPrice = priceMap[set.set_number] ?? null;
                const summary = summaries.get(set.set_number);
                const storeId = summary?.best_store_ids?.[0] ?? null;
                return (
                  <SetCard
                    key={set.id}
                    set={set}
                    bestPrice={bestPrice}
                    priceCount={bestPrice ? 1 : 0}
                    summary={summary}
                    trackAs={{ pageType: 'compare', storeId, storeName: storeId ? compareStoreNames[storeId] ?? null : null, position: index + 1 }}
                  />
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex justify-center gap-2 mt-10 flex-wrap">
                {page > 1 && (
                  <Link
                    href={buildUrl(searchParams, { page: String(page - 1) })}
                    className="px-4 py-2 border-2 border-dark rounded-lg font-bold hover:bg-dark hover:text-white transition-colors text-sm"
                  >
                    ← Previous
                  </Link>
                )}
                <span className="px-4 py-2 text-sm font-bold text-gray-500">
                  Page {page} of {totalPages}
                </span>
                {page < totalPages && (
                  <Link
                    href={buildUrl(searchParams, { page: String(page + 1) })}
                    className="px-4 py-2 border-2 border-dark rounded-lg font-bold hover:bg-dark hover:text-white transition-colors text-sm"
                  >
                    Next →
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="max-w-site mx-auto px-4 pb-8">
        <p className="text-xs text-gray-400 text-center border-t border-border pt-4">
          Always check the final price on the store&apos;s website before you buy.
          LEGO® is a trademark of The LEGO Group which does not sponsor or endorse this site.
        </p>
      </div>
    </div>
  );
}
