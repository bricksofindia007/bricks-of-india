// ABHINAV12 (Abhinav, 2 Oct 2026): the code does NOT apply to already-discounted
// Toycra items. A "with ABHINAV12" price is shown only for a full-price Toycra
// listing: no compare-at (struck-through) price above the listed price, and an
// order of at least ₹500. Everything else gets no code price.
export const ABHINAV12_RATE = 0.12;
export const ABHINAV12_MIN_ORDER = 500;

export interface CodePriceInput {
  store_id: string;
  price_inr: number | null;
  compare_at_price_inr?: number | null;
  /** The set's MRP when known: a listed price below it is a discount even without a compare-at. */
  mrp_inr?: number | null;
}

/** True when the Toycra listing is at full price (no compare-at discount). */
export function isFullPrice(row: Pick<CodePriceInput, 'price_inr' | 'compare_at_price_inr' | 'mrp_inr'>): boolean {
  if (row.price_inr == null) return false;
  if (row.compare_at_price_inr != null && row.compare_at_price_inr > row.price_inr) return false;
  if (row.mrp_inr != null && row.mrp_inr > 0 && row.price_inr < row.mrp_inr) return false;
  return true;
}

/** Price after ABHINAV12, or null when the code doesn't apply. */
export function abhinav12Price(row: CodePriceInput): number | null {
  if (row.store_id !== 'toycra' || row.price_inr == null) return null;
  if (row.price_inr < ABHINAV12_MIN_ORDER || !isFullPrice(row)) return null;
  return Math.round(row.price_inr * (1 - ABHINAV12_RATE));
}

/**
 * The small code box shows only where the code can be used on that row: Toycra has it in stock, and
 * abhinav12Price gives a price (full price, order of ₹500 or more). Not under "Out of stock", not on a reduced set.
 */
export function codeBoxShows(row: CodePriceInput & { in_stock: boolean }): boolean {
  return row.in_stock && abhinav12Price(row) != null;
}
