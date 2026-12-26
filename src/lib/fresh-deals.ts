// The deals the home page and /deals show: only deals whose price is still fresh (within PRICE_STALE_HOURS).
//
// One shared copy holds the deals (the same copy for both pages). A copy can hold a deal whose price has gone past the limit.
// When it does, and the copy is older than 15 minutes, the database is read again, once, and the new copy is stored with a
// 15-minute life. So the database is read at most once in 15 minutes for this, never on every visit. A failed second read
// keeps the first answer. Either way the result is filtered, so an old price is never shown: not as a card, not in a count.
import { dealsFromSummaries, type SetPriceSummary } from '@/lib/price-summary';
import { loadSummaryRows } from '@/lib/price-summary-copy';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { sharedCopyStamped } from '@/lib/shared-copy';
import { isPriceFresh } from '@/lib/price-freshness';

/** The shortest gap between two database reads for old prices. */
export const OLD_PRICE_REREAD_SECONDS = 15 * 60;

const COPY_NAME = 'deals';
const COPY_LIFE_SECONDS = LIST_CLOCKS.deals / 1000;

// Both reads go to the database for the summary rows themselves. The shared price index keeps its own copies for four hours and
// an in-memory copy for an hour, so a read through it could hand back the same old prices again.
async function loadDeals(): Promise<{ value: SetPriceSummary[]; storable: boolean }> {
  const value = dealsFromSummaries(await loadSummaryRows());
  return { value, storable: value.length > 0 };
}

/** Deals with a fresh price, at the time given (default now). */
export async function freshDeals(now: number = Date.now()): Promise<SetPriceSummary[]> {
  const first = await sharedCopyStamped<SetPriceSummary[]>(COPY_NAME, COPY_LIFE_SECONDS, loadDeals);
  let rows = first.value;
  const hasOld = rows.some((d) => !isPriceFresh(d.best_scraped_at, now));
  if (hasOld && now - first.at > OLD_PRICE_REREAD_SECONDS * 1000) {
    try {
      const again = await sharedCopyStamped<SetPriceSummary[]>(COPY_NAME, COPY_LIFE_SECONDS, loadDeals, { lifeCap: OLD_PRICE_REREAD_SECONDS });
      rows = again.value;
    } catch (e) {
      console.warn(`[deals] second read failed, keeping the first copy (${(e as Error).message})`);
    }
  }
  // A deal needs a price and a store to be shown, and the price must be fresh.
  return rows.filter((d) => d.best_price_inr != null && (d.best_store_ids?.length ?? 0) > 0 && isPriceFresh(d.best_scraped_at, now));
}
