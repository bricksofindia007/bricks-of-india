// The shared sort rule for every list of sets. Pure: rows carry their shared price and discount.
import { describe, it, expect } from 'vitest';
import { orderSets, parseSetSort, SET_SORT_LABELS, SET_SORT_VALUES, type SortableSet, type SetSort } from '../src/lib/set-sort';
import { THEME_SORT_OPTIONS, sortThemeRows, parseThemeSort } from '../src/lib/theme-paging';
import { setsListQueryAllowed } from '../worker/edge-cache';

const row = (set_number: string, year: number, pieces: number | null, price: number | null, discount: number | null = null): SortableSet =>
  ({ set_number, year, pieces, price, discount });

// Input is in no particular order. Prices and discounts are the shared ones.
const rows: SortableSet[] = [
  row('10001', 2024, 300, 1000, 20),   // priced, discounted
  row('10002', 2025, 900, 2000, null), // priced, no discount
  row('10003', 2023, null, null, null), // unpriced, no count
  row('10004', 2026, 150, 500, 40),    // priced, best discount
  row('10005', 2022, 1200, null, null), // unpriced
  row('10006', 2024, 600, 3000, 10),   // priced, small discount
];
const ids = (sort: SetSort) => orderSets(rows, sort).map((r) => r.set_number);

describe('the sort words are the same everywhere', () => {
  it('the labels are the shared ones', () => {
    expect(SET_SORT_LABELS).toEqual({
      discount: 'Biggest discount',
      price_asc: 'Price: low to high',
      price_desc: 'Price: high to low',
      newest: 'Newest',
      pieces: 'Most pieces',
      oldest: 'Oldest first',
    });
  });
  it('the theme sort list uses the same words, plus Oldest first, and offers Biggest discount', () => {
    const labels = THEME_SORT_OPTIONS.map((o) => o.label);
    expect(labels).toEqual(['Biggest discount', 'Price: low to high', 'Price: high to low', 'Newest', 'Most pieces', 'Oldest first']);
    expect(THEME_SORT_OPTIONS.map((o) => o.value)).toContain('discount');
  });
});

describe('old addresses keep their sort', () => {
  it('reads both spellings of the price sorts and the theme path values', () => {
    expect(parseSetSort('price-asc')).toBe('price_asc');
    expect(parseSetSort('price_desc')).toBe('price_desc');
    expect(parseSetSort('year-desc')).toBe('newest');
    expect(parseSetSort('year-asc')).toBe('oldest');
    expect(parseSetSort('pieces-desc')).toBe('pieces');
    expect(parseSetSort('discount')).toBe('discount');
  });
  it('an unknown or missing value is the fallback', () => {
    expect(parseSetSort(undefined)).toBe('newest');
    expect(parseSetSort('nonsense')).toBe('newest');
    expect(parseSetSort('nonsense', 'discount')).toBe('discount');
  });
  it('the theme route still reads its own values, and the new discount value', () => {
    expect(parseThemeSort('discount')).toBe('discount');
    expect(parseThemeSort('year-asc')).toBe('year-asc');
    expect(SET_SORT_VALUES).toContain('discount');
  });
});

describe('every sort puts the sets without a price last', () => {
  const sorts: SetSort[] = ['discount', 'price_asc', 'price_desc', 'newest', 'pieces', 'oldest'];
  for (const sort of sorts) {
    it(`${sort}: every priced set comes before every unpriced one`, () => {
      const out = orderSets(rows, sort);
      const firstUnpriced = out.findIndex((r) => r.price == null);
      expect(firstUnpriced).toBeGreaterThan(-1);
      expect(out.slice(firstUnpriced).every((r) => r.price == null)).toBe(true);
      expect(out).toHaveLength(rows.length); // none dropped
    });
  }
});

describe('the orders', () => {
  it('newest: priced newest first, then unpriced newest first', () => {
    // Priced: 2026, 2025, then the two 2024 sets (higher set number first). Unpriced: 2023, then 2022.
    expect(ids('newest')).toEqual(['10004', '10002', '10006', '10001', '10003', '10005']);
  });
  it('price low to high, then high to low; a tie falls to newest', () => {
    expect(ids('price_asc')).toEqual(['10004', '10001', '10002', '10006', '10003', '10005']);
    expect(ids('price_desc')).toEqual(['10006', '10002', '10001', '10004', '10003', '10005']);
  });
  it('most pieces: the unpriced half is ordered by pieces too, not only the priced half', () => {
    // priced: 900, 600, 300, 150 ; unpriced: 1200, then no count
    expect(ids('pieces')).toEqual(['10002', '10006', '10001', '10004', '10005', '10003']);
  });
  it('oldest first: year ascending in both halves', () => {
    expect(ids('oldest')).toEqual(['10001', '10006', '10002', '10004', '10005', '10003']);
  });
  it('biggest discount: discounted sets by discount, then priced sets without one, then unpriced', () => {
    expect(ids('discount')).toEqual(['10004', '10001', '10006', '10002', '10003', '10005']);
  });
  it('a price sort with a discount-less priced set and an unpriced set keeps the newest order in the unpriced half', () => {
    const out = orderSets([row('a', 2020, null, null), row('b', 2026, null, null)], 'price_asc');
    expect(out.map((r) => r.set_number)).toEqual(['b', 'a']);
  });
  it('does not change its input', () => {
    const before = rows.map((r) => r.set_number);
    orderSets(rows, 'price_asc');
    expect(rows.map((r) => r.set_number)).toEqual(before);
  });
});

describe('three tiers: card price, then MRP only, then Price TBD', () => {
  const tiered: SortableSet[] = [
    { set_number: 't1', year: 2020, pieces: 10, price: 900, discount: 5, mrp: 1000 },
    { set_number: 't2', year: 2026, pieces: 10, price: null, discount: null, mrp: 1500 },
    { set_number: 't3', year: 2025, pieces: 10, price: null, discount: null, mrp: null },
  ];
  for (const sort of ['discount', 'price_asc', 'price_desc', 'newest', 'pieces', 'oldest'] as SetSort[]) {
    it('${sort}: priced, then MRP only, then TBD', () => {
      expect(orderSets(tiered, sort).map((r) => r.set_number)).toEqual(['t1', 't2', 't3']);
    });
  }
});

describe('the theme sort uses the same rule', () => {
  it('a theme page puts the unpriced sets last on Biggest discount, and sorts by the shared discount', () => {
    const data = [
      { set_number: 'a', year: 2020, pieces: 10 },
      { set_number: 'b', year: 2021, pieces: 10 },
      { set_number: 'c', year: 2022, pieces: 10 },
    ];
    const price: Record<string, number | null> = { a: 100, b: 100, c: null };
    const disc: Record<string, number | null> = { a: 5, b: 30, c: null };
    const out = sortThemeRows(data, 'discount', (r) => price[r.set_number] ?? null, (r) => disc[r.set_number] ?? null);
    expect(out.map((r) => r.set_number)).toEqual(['b', 'a', 'c']);
  });
});

describe('the edge cache accepts the discount sort', () => {
  it('sort=discount is a cached /sets address', () => {
    expect(setsListQueryAllowed(new URLSearchParams('sort=discount'))).toBe(true);
    expect(setsListQueryAllowed(new URLSearchParams('sort=discount&instock=1&page=2'))).toBe(true);
  });
  it('sort=oldest is not a /sets address', () => {
    expect(setsListQueryAllowed(new URLSearchParams('sort=oldest'))).toBe(false);
  });
});
