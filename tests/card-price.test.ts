// The card's price: one rule for the card and for every sort and filter.
import { describe, it, expect } from 'vitest';
import { cardPrice, type SetPriceSummary } from '../src/lib/price-summary';
import { orderSets, type SetSort, type SortableSet } from '../src/lib/set-sort';

const hoursAgo = (h: number, now: number) => new Date(now - h * 3600 * 1000).toISOString();
const summary = (over: Partial<SetPriceSummary>): SetPriceSummary => ({
  set_id: 'x', anchor_mrp_inr: 1000, anchor_source: 'catalogue', best_price_inr: 800, best_store_ids: ['toycra'],
  best_scraped_at: null, in_stock_store_count: 1, discount_pct: 20, deal_tier: 'deal', ...over,
});

describe('cardPrice: the price the card shows', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  it('a fresh price with a named store is the card price', () => {
    expect(cardPrice(summary({ best_scraped_at: hoursAgo(2, now) }), now)).toBe(800);
  });
  it('a price 30 hours old is no card price (the card only shows 26 hours)', () => {
    expect(cardPrice(summary({ best_scraped_at: hoursAgo(30, now) }), now)).toBeNull();
  });
  it('no store named is no card price', () => {
    expect(cardPrice(summary({ best_store_ids: [], best_scraped_at: hoursAgo(1, now) }), now)).toBeNull();
  });
  it('no summary is no card price', () => {
    expect(cardPrice(null, now)).toBeNull();
  });
});

describe('an old price never ranks as a discount, on any sort', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  // A fresh set with a small discount, and a set whose price is 30 hours old with the biggest discount.
  const fresh = summary({ best_price_inr: 950, discount_pct: 5, best_scraped_at: hoursAgo(2, now) });
  const old = summary({ best_price_inr: 500, discount_pct: 50, best_scraped_at: hoursAgo(30, now) });
  const rows: SortableSet[] = [
    { set_number: 'old', year: 2026, pieces: 100, price: cardPrice(old, now), discount: cardPrice(old, now) != null ? old.discount_pct : null, mrp: old.anchor_mrp_inr },
    { set_number: 'fresh', year: 2020, pieces: 50, price: cardPrice(fresh, now), discount: cardPrice(fresh, now) != null ? fresh.discount_pct : null, mrp: fresh.anchor_mrp_inr },
  ];
  const sorts: SetSort[] = ['discount', 'price_asc', 'price_desc', 'newest', 'pieces', 'oldest'];
  for (const sort of sorts) {
    it(`${sort}: the fresh set comes before the old-price set`, () => {
      const out = orderSets(rows, sort).map((r) => r.set_number);
      expect(out.indexOf('fresh')).toBeLessThan(out.indexOf('old'));
    });
  }
});
