// The prices on a set page, assembled from the shared price index (24 Dec 2026).
//
// A set page's facts (name, theme, pieces, related sets and the news and review links) are one copy per set for 7 days, and
// hold no price. Every price the page shows (its own store prices, its summary, and the prices and summaries of related sets)
// comes from the shared price lists (price-index.ts), each a 4-hour copy, and is filtered by the enabled stores on every read.
import { keepEnabled } from '@/lib/store-filter';
import { normalise, type SetPriceSummary } from '@/lib/price-summary';
import type { PriceIndex } from '@/lib/price-index';

export type PriceListRow = {
  id?: string;
  set_id: string;
  store_id: string;
  price_inr: number | null;
  in_stock: boolean;
  product_url: string | null;
  scraped_at: string;
  compare_at_price_inr?: number | null;
};

export type SummaryListRow = { set_id: string } & Record<string, unknown>;

export type SetPagePrices = {
  store_prices: PriceListRow[];
  summary: SetPriceSummary | null;
  related_prices: { set_id: string; price_inr: number; store_id: string; product_url: string | null; in_stock: boolean; scraped_at: string }[];
  related_summaries: SetPriceSummary[];
};

/** Every price for the set and its related sets, from the index, filtered to the enabled stores. */
export function assembleSetPagePrices(
  setNumber: string,
  relatedNumbers: readonly string[],
  index: PriceIndex,
  enabled: ReadonlySet<string>,
): SetPagePrices {
  const own = keepEnabled(index.bySet.get(setNumber) ?? [], enabled);
  const ownSummary = index.summaries.get(setNumber);

  const others = relatedNumbers.filter((n) => n !== setNumber);
  const relatedPrices = others
    .flatMap((n) => (index.bySet.get(n) ?? []).filter((r) => enabled.has(r.store_id) && r.price_inr != null))
    .map((r) => ({
      set_id: r.set_id,
      price_inr: r.price_inr as number,
      store_id: r.store_id,
      product_url: r.product_url ?? null,
      in_stock: r.in_stock,
      scraped_at: r.scraped_at,
    }));

  const relatedSummaries = others
    .map((n) => index.summaries.get(n))
    .filter((s): s is SummaryListRow => Boolean(s))
    .map((s) => normalise(s));

  return {
    store_prices: own,
    summary: ownSummary ? normalise(ownSummary) : null,
    related_prices: relatedPrices,
    related_summaries: relatedSummaries,
  };
}
