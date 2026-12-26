// Locked pricing rules R2-R6 on the page side (PR-B, 2026-09-26). The numbers
// come from the public.set_price_summary view (migration 20260926020000) so
// /deals, /, set pages and cards can never disagree.
import type { SupabaseClient } from '@supabase/supabase-js';
import { STORE_DISPLAY_NAMES } from './store-display-names';
import { readPriceIndex } from './price-index';
import { isPriceFresh } from './price-freshness';

export const STORE_NAMES: Record<string, string> = { ...STORE_DISPLAY_NAMES };
export const storeName = (id: string) => STORE_NAMES[id] ?? id;

export type DealTier = 'hot' | 'deal';

export type SetPriceSummary = {
  set_id: string;
  anchor_mrp_inr: number | null;
  anchor_source: 'mybrickhouse' | 'toycra' | 'catalogue' | null;
  best_price_inr: number | null;      // cheapest in-stock price scraped inside the freshness window
  best_store_ids: string[] | null;    // every store at that price, alphabetical (R5)
  best_scraped_at: string | null;
  in_stock_store_count: number;       // stores fresh + in stock
  discount_pct: number | null;
  deal_tier: DealTier | null;
};

const COLS = 'set_id, anchor_mrp_inr, anchor_source, best_price_inr, best_store_ids, best_scraped_at, in_stock_store_count, discount_pct, deal_tier';

// Sets whose MRP we can't confirm from the store that sets it, so no MRP (and no discount from one) is shown,
// even if another store lists a compare-at price (3 Oct 2026: 42670 is no longer on LEGO.in).
export const NO_MRP_SETS = new Set(['42670']);

export function normalise(r: any): SetPriceSummary {
  if (NO_MRP_SETS.has(r.set_id)) r = { ...r, anchor_mrp_inr: null, anchor_source: null, discount_pct: null, deal_tier: null };
  return {
    ...r,
    anchor_mrp_inr: r.anchor_mrp_inr == null ? null : Number(r.anchor_mrp_inr),
    best_price_inr: r.best_price_inr == null ? null : Number(r.best_price_inr),
    discount_pct: r.discount_pct == null ? null : Number(r.discount_pct),
  };
}

/**
 * Summaries for the given sets, keyed by set number. Read from the shared summary list (the 4-hour price clock, price-index.ts),
 * so no page request reads the database for them. A read error gives none: cards show no badge rather than failing the page
 * (/deals, getDeals, throws instead, since without the view it has nothing to show).
 */
export async function getPriceSummaries(_sb: unknown, setIds: string[]): Promise<Map<string, SetPriceSummary>> {
  const out = new Map<string, SetPriceSummary>();
  let index: Awaited<ReturnType<typeof readPriceIndex>>;
  try {
    index = await readPriceIndex();
  } catch (e) {
    console.error('[price-summary] summary list read failed:', (e as Error).message);
    return out;
  }
  for (const id of new Set(setIds)) {
    const r = index.summaries.get(id);
    if (r) out.set(id, normalise(r));
  }
  return out;
}

/** The one summary field the reviews page renders: its deal tier (WAIT line). Read through the price function. */
export type ReviewDealSummary = { deal_tier: DealTier | null };


/** Every current deal (R3), biggest discount first. Paginated past PostgREST's 1,000-row cap. */
/**
 * Every set with a deal tier, best discount first (ties by set number). Read from the one shared summary list (price-index);
 * a read error throws (without the list there is nothing to show).
 */
export async function getDeals(_sb: unknown): Promise<SetPriceSummary[]> {
  const idx = await readPriceIndex();
  return dealsFromSummaries(idx.summaries.values());
}

/** The deal rows from a set of summary rows: the rule behind getDeals, also used by the deals copy's own database read. */
export function dealsFromSummaries(rows: Iterable<any>): SetPriceSummary[] {
  return [...rows]
    .filter((r) => r.deal_tier != null && !NO_MRP_SETS.has(r.set_id))
    .sort((x, y) => (Number(y.discount_pct ?? 0) - Number(x.discount_pct ?? 0)) || (x.set_id < y.set_id ? -1 : x.set_id > y.set_id ? 1 : 0))
    .map((r) => normalise(r));
}

/**
 * What the price label beside the best price says (R5/R6):
 *  - 'best'  -- 2+ stores in stock and exactly one is cheapest: "Best Price" badge
 *  - 'tie'   -- 2+ stores share the lowest price: shown together, no badge/trophy
 *  - 'only'  -- exactly one store in stock: "Only at <store>"
 *  - null    -- no fresh in-stock price
 */
export type PriceLabel = { kind: 'best' | 'tie' | 'only'; stores: string[] } | null;

/**
 * The price a card shows, and the only price the sorts and the price and stock filters use:
 * the summary's best price when a store is named for it and the price is fresh, else null. SetCard shows exactly this.
 */
export function cardPrice(s: SetPriceSummary | null | undefined, now: number = Date.now()): number | null {
  if (!s || !s.best_store_ids?.length || s.best_price_inr == null) return null;
  return isPriceFresh(s.best_scraped_at, now) ? s.best_price_inr : null;
}

export function priceLabel(s: SetPriceSummary | null | undefined): PriceLabel {
  if (!s || s.best_price_inr == null || !s.best_store_ids?.length) return null;
  if (s.in_stock_store_count <= 1) return { kind: 'only', stores: s.best_store_ids };
  if (s.best_store_ids.length > 1) return { kind: 'tie', stores: s.best_store_ids };
  return { kind: 'best', stores: s.best_store_ids };
}
