import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  it('picks the highest discount, not the first deal in the list', () => {
    const p = pickTodayDeal([deal({ set_id: 'low', discount_pct: 12, best_price_inr: 4400 }), deal({ set_id: 'high', discount_pct: 35, best_price_inr: 3250 }), deal({ set_id: 'mid', discount_pct: 20 })]);
    expect(p?.set_id).toBe('high');
    expect(p?.discount_pct).toBe(35);
  });
  it('a tie keeps the earlier deal', () => {
    expect(pickTodayDeal([deal({ set_id: 'first', discount_pct: 20 }), deal({ set_id: 'second', discount_pct: 20 })])?.set_id).toBe('first');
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
  it('is on in TypeScript and in the Python mirror (order 30 part D)', () => {
    expect(FEATURE_FLAGS.todayStripHomepage).toBe(true);
    const py = readFileSync(join(__dirname, '..', 'config/feature_flags.py'), 'utf8');
    expect(py).toMatch(/"today_strip_homepage":\s*True/);
  });
  it('adds no database read: the pick reads the deals the homepage already loads', () => {
    const page = readFileSync(join(__dirname, '..', 'src/app/page.tsx'), 'utf8');
    expect(page).toMatch(/todayPick: FEATURE_FLAGS\.todayStripHomepage \? pickTodayDeal\(topDeals\) : null/);
    expect(page).not.toMatch(/from\('[a-z_]*today/);
  });
  it('hides itself when no deal is in stock, and when the set is not in the loaded sets', () => {
    expect(pickTodayDeal([deal({ in_stock_store_count: 0 })])).toBeNull();
    const page = readFileSync(join(__dirname, '..', 'src/app/page.tsx'), 'utf8');
    expect(page).toMatch(/if \(!s\) return null;/);
  });
  it('store names come from the store list (storeName), not from the ids', () => {
    const page = readFileSync(join(__dirname, '..', 'src/app/page.tsx'), 'utf8');
    expect(page).toMatch(/todayPick\.store_ids\.map\(\(id: string\) => storeName\(id\)\)/);
  });
});
