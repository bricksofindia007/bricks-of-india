// The third line on a card: the Toycra price with ABHINAV12. One rule, from abhinav12Price (no second rule here).
// Shown only when Toycra has the set in stock, its price is fresh, the code gives a price (full price, 500 or more),
// and that price is lower than the lowest listed price on the card. It never changes the big price or the order.
import { abhinav12Price } from '@/lib/abhinav12';
import { isPriceFresh } from '@/lib/price-freshness';
import { storeName } from '@/lib/price-summary';
import { formatPrice } from '@/lib/utils';

export type ToycraRow = {
  store_id: string;
  price_inr: number | null;
  in_stock: boolean;
  scraped_at: string | null | undefined;
  compare_at_price_inr?: number | null;
};

export function toycraCodeLine(input: {
  row: ToycraRow | null | undefined;
  /** The lowest listed price on the card. */
  listedLowest: number | null | undefined;
  /** The store names on line two, in order (display names). */
  names: readonly string[];
  /** The verified MRP, when known. */
  mrp?: number | null;
  now?: number;
}): string | null {
  const { row } = input;
  if (!row || row.store_id !== 'toycra' || !row.in_stock) return null;
  if (!isPriceFresh(row.scraped_at, input.now)) return null;
  if (input.listedLowest == null) return null;
  const code = abhinav12Price({
    store_id: 'toycra',
    price_inr: row.price_inr,
    compare_at_price_inr: row.compare_at_price_inr,
    mrp_inr: input.mrp,
  });
  if (code == null || code >= input.listedLowest) return null;
  const toycra = storeName('toycra');
  const onlyToycra = input.names.length === 1 && input.names[0] === toycra;
  return onlyToycra
    ? `${formatPrice(code)} with ABHINAV12`
    : `${formatPrice(code)} at ${toycra} with ABHINAV12`;
}
