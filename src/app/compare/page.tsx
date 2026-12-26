import { loadCardsFor, loadSetSearchList, matchSets } from '@/lib/compare-sets';
import { readPriceIndex } from '@/lib/price-index';
import { keepEnabled } from '@/lib/store-filter';
import { orderCheapestFirst } from '@/lib/compare-order';
import { enabledStoreIds } from '@/lib/stores';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import Image from 'next/image';
import Link from 'next/link';
import { searchSets } from '@/lib/rebrickable';
import { SetCard } from '@/components/sets/SetCard';
import { SearchBar } from '@/components/ui/SearchBar';
import { MASCOTS, THEMES, PRICE_RANGES } from '@/lib/brand';
import { SETS_PRICE_BANDS } from '@/lib/price-bands';
import { SetFilterBar } from '@/components/sets/SetFilterBar';
import { cardPrice, getPriceSummaries } from '@/lib/price-summary';
import { getStores, storeLabels } from '@/lib/stores';
import { mergeRebrickableHits, mergedTotal, stripVariantSuffix } from '@/lib/search-merge';
import { orderSets, parseSetSort, SET_SORT_LABELS, SET_SORT_VALUES, type SetSort } from '@/lib/set-sort';
import { getSetsSkeleton } from '@/lib/sets-skeleton';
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
      discount: cheapest.has(r.n) ? (summaries.get(r.n)?.discount_pct ?? null) : null,
      mrp: summaries.get(r.n)?.anchor_mrp_inr ?? null,
      row: r,
    })),
    sort,
  ).map((x) => x.row);
}

// The price range of a Price box value: a shared band, or an old compare range by its label.
function priceBandFor(value: string): { min: number; max: number } | null {
  if (Object.prototype.hasOwnProperty.call(SETS_PRICE_BANDS, value)) return SETS_PRICE_BANDS[value];
  const r = PRICE_RANGES.find((x) => x.label === value);
  return r ? { min: r.min, max: r.max === Infinity ? Number.MAX_SAFE_INTEGER : r.max } : null;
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
  // The price box: the shared bands; an old compare range (its label) keeps working and stays in the box as its entry.
  const compareSortOptions = [
    { value: 'best', label: q ? 'Best match' : SET_SORT_LABELS.price_asc },
    ...SET_SORT_VALUES.filter((v) => q || v !== 'price_asc').map((v) => ({ value: v, label: SET_SORT_LABELS[v] })),
  ];
  const comparePriceOptions = [
    ...Object.entries(SETS_PRICE_BANDS).map(([k, v]) => ({ value: k, label: v.label })),
    ...(priceFilter && !(priceFilter in SETS_PRICE_BANDS) && PRICE_RANGES.some((r) => r.label === priceFilter)
      ? [{ value: priceFilter, label: priceFilter }]
      : []),
  ];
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
    // The card's own price for every set (cardPrice): the sort, the price range and In stock only read this one number.
    const sums = await getPriceSummaries(null, list.rows.map((r) => r.n));
    const cardCheapest = new Map<string, number>();
    for (const [n, sum] of sums) {
      const p = cardPrice(sum);
      if (p != null) cardCheapest.set(n, p);
    }
    if (priceFilter) {
      const range = priceBandFor(priceFilter);
      if (range) {
        const inRange = new Map([...cardCheapest].filter(([, p]) => p >= range.min && (range.max === Infinity || p <= range.max)));
        const matched = matchSets(list, { q, theme: themeFilter, numbers: new Set(inRange.keys()) });
        const ordered = await orderForCompare(matched, inRange, sortKey, instockOnly);
        total = ordered.length;
        sets = await loadCardsFor(ordered.slice(from, to + 1).map((r) => r.n));
      }
    } else {
      const matched = matchSets(list, { q, theme: themeFilter });
      const ordered = await orderForCompare(matched, cardCheapest, sortKey, instockOnly);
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
        {/* ── The one filter bar ── */}
        <SetFilterBar
          state={{ theme: themeFilter, sort: sortRaw || 'best', price: priceFilter, instock: instockOnly }}
          themeOptions={THEMES.map((t) => ({ value: t.name, label: t.name }))}
          sortOptions={compareSortOptions}
          defaultSort="best"
          priceOptions={comparePriceOptions}
          showStock
          submitTo="/compare"
          clearTo={q ? `/compare?q=${encodeURIComponent(q)}` : '/compare'}
          hidden={q ? { q } : undefined}
        />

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
