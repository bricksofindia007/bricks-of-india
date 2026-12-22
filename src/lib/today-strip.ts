import type { SetPriceSummary } from '@/lib/price-summary';
import { formatPrice } from '@/lib/utils';

export type TodayPick = {
  set_id: string;
  price_inr: number;
  mrp_inr: number;
  discount_pct: number;
  store_ids: string[];
};

/**
 * "Today in LEGO India": the deal with the highest discount among the deals the homepage already loads.
 * Only in-stock deals with a price below their MRP qualify. The list is not relied on for its order.
 * Ties keep the earlier deal. Uses no new data read.
 */
export function pickTodayDeal(deals: SetPriceSummary[]): TodayPick | null {
  let best: TodayPick | null = null;
  for (const d of deals) {
    if (d.best_price_inr == null || !d.anchor_mrp_inr || d.anchor_mrp_inr <= d.best_price_inr) continue;
    if (!d.best_store_ids || d.best_store_ids.length === 0 || d.in_stock_store_count < 1) continue;
    const pct = d.discount_pct ?? Math.round((1 - d.best_price_inr / d.anchor_mrp_inr) * 100);
    if (!best || pct > best.discount_pct) {
      best = { set_id: d.set_id, price_inr: d.best_price_inr, mrp_inr: d.anchor_mrp_inr, discount_pct: pct, store_ids: d.best_store_ids };
    }
  }
  return best;
}

/** The one line shown. States only what the data shows: price, stores, discount, MRP. No dates, no timestamps (G19). */
export function todayLine(pick: TodayPick, setName: string, storeNames: string[]): string {
  const stores = storeNames.length > 1 ? `${storeNames.slice(0, -1).join(', ')} and ${storeNames[storeNames.length - 1]}` : storeNames[0] ?? '';
  return `Today in LEGO India: ${setName} is ${formatPrice(pick.price_inr)} at ${stores}, ${pick.discount_pct}% under its MRP of ${formatPrice(pick.mrp_inr)}.`;
}
