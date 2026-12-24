// The whole set_price_summary table as one shared KV copy, on the price clock (4 hours), for set pages (24 Dec 2026).
// It sits beside the shared store price list (store-price-copy.ts). A read error throws: nothing is stored.
import { cachedList, readAllRows, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { createServerClient } from '@/lib/supabase';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import type { SummaryListRow } from '@/lib/set-page-prices';

/** Every set_price_summary row, read a page at a time. Throws on any read error. */
export async function loadSummaryRows(): Promise<SummaryListRow[]> {
  const supabase = createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS });
  return readAllRows<SummaryListRow>((from, to) =>
    supabase.from('set_price_summary').select('*').order('set_id', { ascending: true }).range(from, to));
}

/** The shared copy of the summary list (LIST_CLOCKS.priceList, 4 hours). */
export function readSummaryRows(): Promise<SummaryListRow[]> {
  return cachedList('all-price-summaries', LIST_CLOCKS.priceList, loadSummaryRows);
}
