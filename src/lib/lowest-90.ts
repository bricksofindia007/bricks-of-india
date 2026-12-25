// "Lowest in 90 days": the tag on a shop's price. Pure: no network, no database, no storage. Shows no date and no number of
// days other than the one in its name. The rules (owner, 25 Dec 2026):
//  - the shop has prices of the set on at least 60 of the last 90 days;
//  - the shop's price is in stock and its scrape is not older than the site's limit (48 hours);
//  - today's price is the lowest or equal: it is no higher than any in-stock price of ANY shop in the 90 days;
//  - one shop's price is compared with our lowest of all shops.
// A price history row is a change: it holds from its time until the next row. The last row runs to now only when the
// current price is the same as that last change.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WINDOW_DAYS = 90;
export const MIN_PRICED_DAYS = 60;
export const STALE_MS = 48 * 60 * 60 * 1000;
export const LOWEST_IN_90_DAYS = 'Lowest in 90 days';

export type ChangeRow = { at: number; price: number | null; inStock: boolean | null };
export type CurrentRow = { price: number | null; inStock: boolean | null; scrapedAt: number };
export type ShopHistory = { changes: ChangeRow[]; current: CurrentRow | null };

type Seg = { from: number; to: number; price: number; inStock: boolean | null };

/**
 * The priced segments of one shop inside the window, from its change rows and its current row.
 * A change row without a price means the shop stopped listing the set there: the old price ends at that row.
 */
function segmentsOf(h: ShopHistory, start: number, now: number): Seg[] {
  const changes = [...h.changes].filter((r) => Number.isFinite(r.at) && r.at <= now).sort((a, b) => a.at - b.at);
  if (changes.length === 0) return [];
  const lastRow = changes[changes.length - 1];
  const cur = h.current;
  const fresh = !!cur && now - cur.scrapedAt <= STALE_MS;
  const curMatches = lastRow.price != null && !!cur && fresh && cur.price != null && cur.price === lastRow.price;
  const trailingEnd = curMatches ? now : lastRow.at;

  // The baseline: the last change at or before the window start (its price may be null: then nothing is priced from the start).
  const points: { at: number; price: number | null; inStock: boolean | null }[] = [];
  let baseline: ChangeRow | null = null;
  for (const r of changes) if (r.at <= start) baseline = r;
  if (baseline) points.push({ at: start, price: baseline.price, inStock: baseline.inStock });
  for (const r of changes) if (r.at > start) points.push({ at: r.at, price: r.price, inStock: r.inStock });

  const segs: Seg[] = [];
  for (let i = 0; i < points.length; i++) {
    const price = points[i].price;
    if (price == null) continue;
    const to = i + 1 < points.length ? points[i + 1].at : trailingEnd;
    const from = Math.max(points[i].at, start);
    if (to > from) segs.push({ from, to, price, inStock: points[i].inStock });
  }
  return segs;
}

/**
 * The shops whose current price carries the tag. Input: one history per shop, for one set.
 * Returns the shop ids (keys of the input) that show "Lowest in 90 days".
 */
export function lowestInNinetyDays(shops: Record<string, ShopHistory>, nowMs: number): string[] {
  const start = nowMs - WINDOW_DAYS * DAY_MS;
  const segsBy = new Map<string, Seg[]>();
  for (const [id, h] of Object.entries(shops)) segsBy.set(id, segmentsOf(h, start, nowMs));

  // Our lowest of all shops, over the window: every in-stock priced segment of every shop, and every shop's fresh in-stock current price.
  let lowestAll = Infinity;
  for (const [id, segs] of segsBy) {
    for (const s of segs) if (s.inStock === true) lowestAll = Math.min(lowestAll, s.price);
    const c = shops[id].current;
    if (c && c.price != null && c.inStock === true && nowMs - c.scrapedAt <= STALE_MS) lowestAll = Math.min(lowestAll, c.price);
  }

  const tagged: string[] = [];
  for (const [id, segs] of segsBy) {
    const c = shops[id].current;
    if (!c || c.price == null || c.inStock !== true) continue;          // in stock only
    if (nowMs - c.scrapedAt > STALE_MS) continue;                       // not older than the limit
    const pricedMs = mergedCoverageMs(segs);
    if (pricedMs < MIN_PRICED_DAYS * DAY_MS) continue;                 // at least 60 of the last 90 days
    if (segs.some((s) => s.inStock === null)) continue;                // an unknown stock state in the window blocks the tag
    if (c.price <= lowestAll) tagged.push(id);
  }
  return tagged.sort();
}

/** Total time the shop had a price inside the window (segments do not overlap). */
function mergedCoverageMs(segs: Seg[]): number {
  return segs.reduce((sum, s) => sum + (s.to - s.from), 0);
}

/** A request returns at most this many history rows. The read asks for the newest first, with this limit. */
export const HISTORY_ROW_LIMIT = 1000;

/**
 * Pure. False when the history read came back full and its oldest row is still inside the window: then the rows before
 * it are missing and the start of the window cannot be known, so no set gets the tag.
 */
export function historyIsWhole(rows: { recorded_at: string }[], nowMs: number): boolean {
  if (rows.length < HISTORY_ROW_LIMIT) return true;
  const oldest = Math.min(...rows.map((r) => Date.parse(r.recorded_at)));
  return oldest < nowMs - WINDOW_DAYS * DAY_MS;
}

/**
 * Pure. Rows as the database holds them (price_history: store_id, price_inr, in_stock, recorded_at; store_prices:
 * store_id, price_inr, in_stock, scraped_at) to the store ids that carry the tag. Only enabled shops count, on both sides.
 * A change row without a price ends the old price there: the shop stopped listing the set.
 */
export function lowestTagsFor(
  historyRows: { store_id: string; price_inr: number | string | null; in_stock: boolean | null; recorded_at: string }[],
  storeRows: { store_id: string; price_inr: number | string | null; in_stock: boolean | null; scraped_at: string }[],
  nowMs: number,
  enabled?: ReadonlySet<string>,
): string[] {
  if (!historyIsWhole(historyRows, nowMs)) return [];
  const on = (id: string) => !enabled || enabled.has(id);
  const num = (v: number | string | null) => (v == null ? null : Number(v));
  const shops: Record<string, ShopHistory> = {};
  const slot = (id: string): ShopHistory => (shops[id] ??= { changes: [], current: null });
  for (const r of historyRows) {
    if (!on(r.store_id)) continue;
    slot(r.store_id).changes.push({ at: Date.parse(r.recorded_at), price: num(r.price_inr), inStock: r.in_stock });
  }
  for (const r of storeRows) {
    if (!on(r.store_id)) continue;
    slot(r.store_id).current = { price: num(r.price_inr), inStock: r.in_stock, scrapedAt: Date.parse(r.scraped_at) };
  }
  return lowestInNinetyDays(shops, nowMs);
}
