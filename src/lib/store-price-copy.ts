// The whole store price list as one shared KV copy, for the /sets price list and price drops.
//
// The copy holds every store_prices row, unfiltered. The enabled-store filter runs on every read (the store list has its own
// 24 h copy), so a store switched off stops showing as soon as the store list changes.
//
// The load reads with no data cache (revalidate 0), so a refreshed copy is fresh from the database, and the 48-hour bound
// on a shown price counts the copy's age only once (price-freshness.ts). A read error throws: nothing is stored, and the
// last good copy keeps serving until the next refresh.
import { cachedList, readAllRows, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { createServerClient } from '@/lib/supabase';

export type StorePriceCopyRow = {
  id: string;
  set_id: string;
  store_id: string;
  price_inr: number | null;
  in_stock: boolean;
  product_url: string | null;
  scraped_at: string;
  compare_at_price_inr: number | null;
};

/** Every store_prices row, read a page at a time. Throws on any read error (a partial list is never returned). */
export async function loadStorePriceRows(): Promise<StorePriceCopyRow[]> {
  const supabase = createServerClient({ revalidate: 0 });
  return readAllRows<StorePriceCopyRow>((from, to) =>
    supabase
      .from('store_prices')
      .select('id, set_id, store_id, price_inr, in_stock, product_url, scraped_at, compare_at_price_inr')
      .order('id', { ascending: true })
      .range(from, to));
}

/** The shared copy of the whole price list (LIST_CLOCKS.priceList). */
export function readStorePriceRows(): Promise<StorePriceCopyRow[]> {
  return cachedList('all-store-prices', LIST_CLOCKS.priceList, loadStorePriceRows);
}
