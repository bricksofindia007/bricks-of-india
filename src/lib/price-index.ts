// The two shared price lists, parsed once and kept in this Worker's memory for up to an hour, with a lookup by set number
// (24 Dec 2026). A set page reads its prices from here, so it does not parse the 0.9 MB list on each request.
//
// The index's time (`at`) is the older of the two lists' read times: the time the oldest price on the page was read.
import { loadStorePriceRows } from '@/lib/store-price-copy';
import { loadSummaryRows } from '@/lib/price-summary-copy';
import { sharedCopyStamped } from '@/lib/shared-copy';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import type { PriceListRow, SummaryListRow } from '@/lib/set-page-prices';

/** Kept in this Worker's memory at most this long (ms). */
export const PRICE_INDEX_MEMORY_MS = 3600 * 1000;

export type PriceIndex = {
  /** The older of the two lists' read times (ms). */
  at: number;
  bySet: Map<string, PriceListRow[]>;
  summaries: Map<string, SummaryListRow>;
};

export function buildPriceIndex(prices: readonly PriceListRow[], summaries: readonly SummaryListRow[], at: number): PriceIndex {
  const bySet = new Map<string, PriceListRow[]>();
  for (const r of prices) {
    const list = bySet.get(r.set_id);
    if (list) list.push(r);
    else bySet.set(r.set_id, [r]);
  }
  const sums = new Map<string, SummaryListRow>();
  for (const s of summaries) sums.set(s.set_id, s);
  return { at, bySet, summaries: sums };
}

let memo: { loadedAt: number; index: PriceIndex } | null = null;

/** Reads (or reuses) the index. Throws when a list cannot be read: the page then shows its error, as before. */
export async function readPriceIndex(now: number = Date.now()): Promise<PriceIndex> {
  const life = LIST_CLOCKS.priceList / 1000;
  if (memo && now - memo.loadedAt < PRICE_INDEX_MEMORY_MS && now - memo.index.at < LIST_CLOCKS.priceList) return memo.index;
  const [p, s] = await Promise.all([
    sharedCopyStamped<PriceListRow[]>('prices-all', life, async () => ({ value: await loadStorePriceRows(), storable: true })),
    sharedCopyStamped<SummaryListRow[]>('summaries-all', life, async () => ({ value: await loadSummaryRows(), storable: true })),
  ]);
  const index = buildPriceIndex(p.value, s.value, Math.min(p.at, s.at));
  memo = { loadedAt: now, index };
  return index;
}

/** Test hook. */
export function clearPriceIndex(): void {
  memo = null;
}
