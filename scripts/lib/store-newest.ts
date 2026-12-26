// Per-shop freshness for the catalogue audit (order 90 E1). The audit asks each shop that is switched on for its one
// newest price row, so a shop that has stopped cannot drop out of the check behind newer rows of other shops.
// A shop with no row at all is a failure; so is a shop whose newest row is older than the limit.

export type StoreFreshnessProblem =
  | { kind: 'no_rows'; store: string }
  | { kind: 'stale'; store: string; days: number };

/**
 * enabledIds: the shops with display_enabled = true (from the stores table).
 * newestByStore: the scraped_at of each shop's one newest store_prices row, or undefined when it has none.
 */
export function storeFreshnessProblems(
  enabledIds: string[],
  newestByStore: Record<string, string | null | undefined>,
  now: number,
  maxDays = 8,
): StoreFreshnessProblem[] {
  const problems: StoreFreshnessProblem[] = [];
  for (const store of enabledIds) {
    const latest = newestByStore[store];
    if (!latest) {
      problems.push({ kind: 'no_rows', store });
      continue;
    }
    const days = (now - new Date(latest).getTime()) / 86400000;
    if (days > maxDays) problems.push({ kind: 'stale', store, days });
  }
  return problems;
}
