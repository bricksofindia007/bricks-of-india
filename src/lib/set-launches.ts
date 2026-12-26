// Helpers for the upcoming sets page. Pure: no database calls here, so they can be tested directly.
import { PRICE_BOUND_HOURS } from '@/lib/price-freshness';
import { STORE_DISPLAY_NAMES, storeDisplayName } from '@/lib/store-display-names';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A date as the site writes it, for example 1 January 2027. Uses the date only, never a time zone shift. */
export function formatLaunchDate(iso: string): string {
  if (!DATE_RE.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// ---- India status (the price rules) ----
// What we hold, and nothing more: the price summary for the set.
// "On sale in India" needs a shown store that has the set in stock at a price read within the 48-hour bound;
// the summary's own count alone is not enough (no store name, no age check).

export type TrackerPrice = {
  best_price_inr: number | null;
  best_store_ids: string[] | null;
  in_stock_store_count: number;
  best_scraped_at: string | null;
};

export type IndiaStatus = {
  onSale: boolean;
  price: number | null;   // the cheapest in-stock price at a shown store, when onSale
  store: string | null;   // the display name of that store, when onSale
};

/** Pure: India status for one set. Not on sale unless a shown store, in stock, priced, read within the bound. */
export function indiaStatus(p: TrackerPrice | null | undefined, now = Date.now()): IndiaStatus {
  const none: IndiaStatus = { onSale: false, price: null, store: null };
  if (!p || p.best_price_inr == null || p.in_stock_store_count <= 0 || !p.best_scraped_at) return none;
  const age = (now - Date.parse(p.best_scraped_at)) / 3_600_000;
  if (!Number.isFinite(age) || age < 0 || age > PRICE_BOUND_HOURS) return none;
  const shown = (p.best_store_ids ?? []).filter((id) => id in STORE_DISPLAY_NAMES);
  if (shown.length === 0) return none;
  return { onSale: true, price: p.best_price_inr, store: storeDisplayName(shown[0]) };
}
