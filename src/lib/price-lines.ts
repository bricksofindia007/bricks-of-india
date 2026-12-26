// The two price lines on every set card (set cards, Deals, the home lists). Pure: the same rules everywhere.
//   Line 1: the price; the MRP struck through when it is above the price; "45% off" when the discount is 10 or more;
//           "At MRP" when the price equals the MRP; "MRP ₹x" when the price is above it; nothing when there is no MRP.
//   Line 2: who has it, in words: "Only at X", "Cheapest at X" (one store lower than another in stock), or
//           "Same price at X and Y" (a tie is never called cheapest).
// The discount is rounded down everywhere (one function, discountPercent).
import { isPriceFresh } from '@/lib/price-freshness';

export type PriceKind = 'best' | 'tie' | 'only' | null;

/** The discount as a whole percent, rounded down. Null when there is no discount figure. */
export function discountPercent(pct: number | null | undefined): number | null {
  return pct == null || !Number.isFinite(pct) ? null : Math.floor(pct);
}

export type LineOne = {
  price: number;
  /** The MRP to show struck through (the MRP is above the price). */
  strikeMrp: number | null;
  /** The percent off, when it is 10 or more. */
  off: number | null;
  /** The price equals the MRP. */
  atMrp: boolean;
  /** The MRP is below the price: shown as "MRP ₹x", not struck through. */
  mrpAbove: number | null;
};

export function priceLineOne(input: { price: number | null | undefined; mrp: number | null | undefined; pct?: number | null }): LineOne | null {
  if (input.price == null) return null;
  const price = input.price;
  const mrp = input.mrp ?? null;
  if (mrp == null) return { price, strikeMrp: null, off: null, atMrp: false, mrpAbove: null };
  if (mrp > price) {
    const computed = mrp > 0 ? (mrp - price) / mrp * 100 : null;
    const off = discountPercent(input.pct ?? computed);
    return { price, strikeMrp: mrp, off: off != null && off >= 10 ? off : null, atMrp: false, mrpAbove: null };
  }
  if (mrp === price) return { price, strikeMrp: null, off: null, atMrp: true, mrpAbove: null };
  return { price, strikeMrp: null, off: null, atMrp: false, mrpAbove: mrp };
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Line 2. `names` are the store names at the best price, in order. Null when the case does not apply. */
export function priceLineTwo(kind: PriceKind, names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (kind === 'only') return `Only at ${names[0]}`;
  if (kind === 'best') return `Cheapest at ${names[0]}`;
  if (kind === 'tie' && names.length >= 2) return `Same price at ${joinNames(names)}`;
  return null;
}

/** Whether a price may be shown at all: fresh, and a store names it. */
export function priceMayShow(scrapedAt: string | null | undefined, hasStore: boolean, now: number = Date.now()): boolean {
  return hasStore && isPriceFresh(scrapedAt, now);
}
