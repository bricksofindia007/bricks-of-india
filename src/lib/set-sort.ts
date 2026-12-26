// The one set of sort words and the one ordering rule for every list of sets: /sets, /deals, /compare and the theme pages
// (order 89, draft two, B2 and B3). Pure: the pages pass in rows that already carry their shared price and discount.
//
// Rule for every sort: a set with no price comes last. Sets with a price come first, in the chosen order; sets without one
// follow, in newest order. "Biggest discount" has a middle group: a priced set with no discount sits after the discounted ones.

export type SetSort = 'discount' | 'price_asc' | 'price_desc' | 'newest' | 'pieces' | 'oldest';

/** The words shown in every sort box. Same words on every page. */
export const SET_SORT_LABELS: Record<SetSort, string> = {
  discount: 'Biggest discount',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  newest: 'Newest',
  pieces: 'Most pieces',
  oldest: 'Oldest first',
};

/** The sorts every list offers. Theme pages add "Oldest first" (see THEME_SORT_VALUES). */
export const SET_SORT_VALUES: SetSort[] = ['discount', 'price_asc', 'price_desc', 'newest', 'pieces'];

/**
 * Old addresses keep working: the theme pages' path values (year-desc, year-asc, price-asc, price-desc, pieces-desc) and the
 * /sets query values with a hyphen. Each maps to the one sort it always meant.
 */
const LEGACY: Record<string, SetSort> = {
  'price-asc': 'price_asc',
  'price-desc': 'price_desc',
  'year-desc': 'newest',
  'year-asc': 'oldest',
  'pieces-desc': 'pieces',
};

/** Reads a sort from an address (either spelling). Anything unknown is the given fallback. */
export function parseSetSort(raw: string | null | undefined, fallback: SetSort = 'newest'): SetSort {
  if (!raw) return fallback;
  if (raw in LEGACY) return LEGACY[raw];
  if ((SET_SORT_VALUES as string[]).includes(raw) || raw === 'oldest') return raw as SetSort;
  return fallback;
}

export type SortableSet = {
  set_number: string;
  year: number | null;
  pieces: number | null;
  /** Cheapest in-stock price inside the price bound, or null (a price past its bound counts as no price). */
  price: number | null;
  /** The discount the set's card shows (shared price summaries), or null. */
  discount: number | null;
};

const cmpSetNumberDesc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
const cmpSetNumberAsc = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Newest first: year descending, then set number descending (the order /sets has always used). */
const newestFirst = (a: SortableSet, b: SortableSet) =>
  (b.year ?? 0) - (a.year ?? 0) || cmpSetNumberDesc(a.set_number, b.set_number);

/** Oldest first: year ascending, then set number ascending. */
const oldestFirst = (a: SortableSet, b: SortableSet) =>
  (a.year ?? 0) - (b.year ?? 0) || cmpSetNumberAsc(a.set_number, b.set_number);

/** Most pieces: pieces descending, a set with no count after the others, then newest first. */
const mostPieces = (a: SortableSet, b: SortableSet) => {
  const ap = a.pieces ?? null;
  const bp = b.pieces ?? null;
  if (ap === null && bp === null) return newestFirst(a, b);
  if (ap === null) return 1;
  if (bp === null) return -1;
  return bp - ap || newestFirst(a, b);
};

/**
 * Orders rows for one sort. Returns a new array; the input is not changed.
 * Every sort puts the priced sets first and the unpriced ones last (B3). Within each half the chosen order holds, so an
 * unpriced set still follows the sort's own rule (Most pieces orders its unpriced sets by pieces, Oldest first by year).
 */
export function orderSets<T extends SortableSet>(rows: readonly T[], sort: SetSort): T[] {
  const priced = rows.filter((r) => r.price != null);
  const unpriced = rows.filter((r) => r.price == null);

  // The order inside each half. Price sorts have no price to compare in the unpriced half, so it is newest first there.
  const half: (a: SortableSet, b: SortableSet) => number =
    sort === 'pieces' ? mostPieces : sort === 'oldest' ? oldestFirst : newestFirst;
  const pricedCmp: (a: T, b: T) => number = (() => {
    switch (sort) {
      case 'price_asc':  return (a, b) => (a.price as number) - (b.price as number) || newestFirst(a, b);
      case 'price_desc': return (a, b) => (b.price as number) - (a.price as number) || newestFirst(a, b);
      default:           return half;
    }
  })();

  if (sort === 'discount') {
    const discounted = priced.filter((r) => r.discount != null)
      .sort((a, b) => (b.discount as number) - (a.discount as number) || newestFirst(a, b));
    const pricedNoDiscount = priced.filter((r) => r.discount == null).sort(newestFirst);
    return [...discounted, ...pricedNoDiscount, ...unpriced.sort(newestFirst)];
  }

  return [...priced.sort(pricedCmp), ...unpriced.sort(half)];
}
