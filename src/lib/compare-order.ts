import { isPriceFresh } from '@/lib/price-freshness';

/** The cheapest fresh in-stock price of each set, from the shared price list. */
export function cheapestFreshPrices(
  rows: readonly { set_id: string; price_inr: number | null; scraped_at: string | null; in_stock: boolean }[],
  now: number = Date.now(),
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (!r.in_stock || r.price_inr == null || !isPriceFresh(r.scraped_at, now)) continue;
    const cur = out.get(r.set_id);
    if (cur === undefined || r.price_inr < cur) out.set(r.set_id, r.price_inr);
  }
  return out;
}

/**
 * Cheapest first across every match: sets with a fresh price come first, lowest price first;
 * sets without one follow in search order. Ties keep search order (the sort is stable).
 */
export function orderCheapestFirst<T extends { n: string }>(rows: readonly T[], cheapest: ReadonlyMap<string, number>): T[] {
  const priced = rows.filter((r) => cheapest.has(r.n)).sort((a, b) => (cheapest.get(a.n) as number) - (cheapest.get(b.n) as number));
  const unpriced = rows.filter((r) => !cheapest.has(r.n));
  return [...priced, ...unpriced];
}
