import { describe, it, expect } from 'vitest';
import { pickTodayDeal, todayLine } from '@/lib/today-strip';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import type { SetPriceSummary } from '@/lib/price-summary';

const deal = (over: Partial<SetPriceSummary>): SetPriceSummary => ({
  set_id: '10001', anchor_mrp_inr: 5000, anchor_source: 'mybrickhouse', best_price_inr: 4000,
  best_store_ids: ['mybrickhouse'], best_scraped_at: '2026-12-20T00:00:00Z', in_stock_store_count: 1,
  discount_pct: 20, deal_tier: 'deal', ...over,
});

describe('today strip: pick', () => {
  it('picks the first deal in order that has a price below MRP and a store in stock', () => {
    const p = pickTodayDeal([deal({ set_id: 'a', in_stock_store_count: 0 }), deal({ set_id: 'b' }), deal({ set_id: 'c' })]);
    expect(p?.set_id).toBe('b');
    expect(p?.price_inr).toBe(4000);
    expect(p?.discount_pct).toBe(20);
  });
  it('skips a set with no MRP, or a price not below MRP', () => {
    expect(pickTodayDeal([deal({ anchor_mrp_inr: null }), deal({ set_id: 'x', best_price_inr: 5000 })])).toBeNull();
  });
  it('returns null for an empty list', () => {
    expect(pickTodayDeal([])).toBeNull();
  });
});

describe('today strip: line', () => {
  it('states the price, stores, discount and MRP from the data, with no dates', () => {
    const p = pickTodayDeal([deal({})])!;
    const line = todayLine(p, '10001 Example Set', ['MyBrickHouse', 'Toycra']);
    expect(line).toBe('Today in LEGO India: 10001 Example Set is ₹4,000 at MyBrickHouse and Toycra, 20% under its MRP of ₹5,000.');
    expect(line).not.toMatch(/scraped|updated|\d{1,2}:\d{2}/i);
  });
});

describe('today strip: flag', () => {
  it('is off by default', () => {
    expect(FEATURE_FLAGS.todayStripHomepage).toBe(false);
  });
});
