import type { SetPriceSummary } from '@/lib/price-summary';

export type TodayPick = {
  set_id: string;
  price_inr: number;
  mrp_inr: number;
  discount_pct: number;
  store_ids: string[];
};

/**
 * "Today in LEGO India": the first deal (the deals list is already sorted by discount) that has a price
 * below its MRP and at least one store in stock. Uses only the deals already loaded for the homepage.
 */
export function pickTodayDeal(deals: SetPriceSummary[]): TodayPick | null {
  for (const d of deals) {
    if (d.best_price_inr == null || !d.anchor_mrp_inr || d.anchor_mrp_inr <= d.best_price_inr) continue;
    if (!d.best_store_ids || d.best_store_ids.length === 0 || d.in_stock_store_count < 1) continue;
    const pct = d.discount_pct ?? Math.round((1 - d.best_price_inr / d.anchor_mrp_inr) * 100);
    return { set_id: d.set_id, price_inr: d.best_price_inr, mrp_inr: d.anchor_mrp_inr, discount_pct: pct, store_ids: d.best_store_ids };
  }
  return null;
}

/** The one line shown. States only what the data shows: price, stores, discount, MRP. No dates, no timestamps (G19). */
export function todayLine(pick: TodayPick, setName: string, storeNames: string[]): string {
  const stores = storeNames.length > 1 ? `${storeNames.slice(0, -1).join(', ')} and ${storeNames[storeNames.length - 1]}` : storeNames[0] ?? '';
  return `Today in LEGO India: ${setName} is ₹${pick.price_inr.toLocaleString('en-IN')} at ${stores}, ${pick.discount_pct}% under its MRP of ₹${pick.mrp_inr.toLocaleString('en-IN')}.`;
}
