// The prices on a set page, assembled from the shared lists (24 Dec 2026).
//
// A set page's facts (name, theme, pieces, related sets, news and review links) are one copy per set for 7 days, and hold no
// price. Every price the page shows (its own store prices, its summary, the prices and summaries of related sets) comes from
// the shared price list and the shared summary list, each a 4-hour copy, and is filtered by the enabled stores on every
// read. So a set that gets its first price shows it within 4 hours, whatever the age of its facts copy.
import { keepEnabled } from '@/lib/store-filter';
import { normalise, type SetPriceSummary } from '@/lib/price-summary';

export type PriceListRow = {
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

/**
 * Every price for the set and its related sets, from the shared lists, filtered to the enabled stores.
 * `relatedNumbers` are the set numbers of the related sets (from the facts copy).
 */
export function assembleSetPagePrices(
  setNumber: string,
  relatedNumbers: readonly string[],
  priceRows: readonly PriceListRow[],
  summaryRows: readonly SummaryListRow[],
  enabled: ReadonlySet<string>,
): SetPagePrices {
  const wanted = new Set([setNumber, ...relatedNumbers]);
  const enabledRows = priceRows.filter((r) => wanted.has(r.set_id) && enabled.has(r.store_id));

  const own = keepEnabled(enabledRows.filter((r) => r.set_id === setNumber), enabled);
  const ownSummaryRow = summaryRows.find((s) => s.set_id === setNumber);

  const relatedPrices = enabledRows
    .filter((r) => r.set_id !== setNumber && r.price_inr != null)
    .map((r) => ({
      set_id: r.set_id,
      price_inr: r.price_inr as number,
      store_id: r.store_id,
      product_url: r.product_url ?? null,
      in_stock: r.in_stock,
      scraped_at: r.scraped_at,
    }));

  const relatedSummaries = summaryRows
    .filter((s) => s.set_id !== setNumber && relatedNumbers.includes(s.set_id))
    .map((s) => normalise(s));

  return {
    store_prices: own,
    summary: ownSummaryRow ? normalise(ownSummaryRow) : null,
    related_prices: relatedPrices,
    related_summaries: relatedSummaries,
  };
}
