// The review page's prices and stock history (24 Dec 2026). Kept out of the page file: a Next.js page may export only its page fields.
import { readPriceIndex } from '@/lib/price-index';
import { enabledStoreIds } from '@/lib/stores';
import { keepEnabled } from '@/lib/store-filter';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { createServerClient } from '@/lib/supabase';
import type { ReviewDealSummary } from '@/lib/price-summary';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { RETIRED_IN_INDIA_DAYS } from '@/lib/india-status';
import { must } from '@/lib/read-result';

// The review's prices for one set: the store prices, the recent stock events and the deal tier. One copy per set on the 4-hour
// price clock, so a shown price is never older than the price bound allows.
// The stock history of the set (last 14 days, for the India status line): the only copy here, 4 hours on the price clock.
// Prices are not in it: the store prices and the deal tier come from the one shared price list (price-index).
const loadReviewStockHistory = storedCache(async (setNumber: string, trackedIds: string[]) => {
  const priceClient = createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS });
  const since = new Date(Date.now() - RETIRED_IN_INDIA_DAYS * 864e5).toISOString();
  // Item 0: stock activity in the last 14 days (India status input). The function returns the
  // newest 200 rows for the set (the function's cap); the window is applied here.
  const historyRows = must(await priceClient.rpc('get_price_history', { p_set_number: setNumber, p_limit: 200 }));
  const history = ((historyRows ?? []) as { store_id: string; recorded_at: string }[]).filter((h) => h.recorded_at >= since);
  const tracked = new Set(trackedIds);
  return history.filter((h) => tracked.has(h.store_id)).map((h) => h.recorded_at);
}, ['review_stock_history'], { revalidate: LIST_CLOCKS.priceList / 1000 });

/** The review's price data: store prices and the deal tier from the shared price list (by set number), and the stock history. */
export async function loadReviewPrices(setNumber: string, trackedIds: string[]) {
  const idx = await readPriceIndex();
  const enabled = await enabledStoreIds();
  return {
    storePrices: keepEnabled(idx.bySet.get(setNumber) ?? [], enabled) as any[],
    summary: ((sum) => (sum ? { deal_tier: (sum.deal_tier ?? null) as ReviewDealSummary['deal_tier'] } : null))(idx.summaries.get(setNumber)),
    // The MRP the set page decides the code box with (anchor_mrp_inr), so both pages agree on one set.
    anchorMrp: ((idx.summaries.get(setNumber) as { anchor_mrp_inr?: number | null } | undefined)?.anchor_mrp_inr ?? null) as number | null,
    recentStockEventsAt: await loadReviewStockHistory(setNumber, trackedIds),
  };
}

