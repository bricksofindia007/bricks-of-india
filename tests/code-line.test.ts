// The Toycra code line on a card: one rule (abhinav12Price), shown only when every condition holds.
import { describe, it, expect } from 'vitest';
import { toycraCodeLine } from '../src/lib/code-line';
import { storeName } from '../src/lib/price-summary';

const NOW = Date.parse('2026-12-26T06:00:00Z');
const FRESH = new Date(NOW - 60 * 60 * 1000).toISOString();
const STALE = new Date(NOW - 40 * 60 * 60 * 1000).toISOString();
const TOY = storeName('toycra');
const row = (over: Record<string, unknown> = {}) => ({ store_id: 'toycra', price_inr: 2500, in_stock: true, scraped_at: FRESH, compare_at_price_inr: null, ...over });
const line = (r: any, listedLowest: number | null, names: string[], mrp: number | null = null) =>
  toycraCodeLine({ row: r, listedLowest, names, mrp, now: NOW });

describe('the Toycra code line', () => {
  it('Toycra discounted (a compare-at above its price): no line', () => {
    expect(line(row({ compare_at_price_inr: 3200 }), 2500, [TOY])).toBeNull();
  });
  it('under 500 (the code does not apply): no line', () => {
    expect(line(row({ price_inr: 480 }), 480, [TOY])).toBeNull();
  });
  it('equal at both stores: a line that names Toycra', () => {
    expect(line(row({ price_inr: 2500 }), 2500, ['LEGO.in', TOY])).toBe(`₹2,200 at ${TOY} with ABHINAV12`);
  });
  it('LEGO.in far cheaper: no line', () => {
    expect(line(row({ price_inr: 2500 }), 1500, ['LEGO.in'])).toBeNull();
  });
  it('only Toycra: a line without the store name', () => {
    expect(line(row({ price_inr: 2419 }), 2419, [TOY])).toBe('₹2,129 with ABHINAV12');
  });
  it('an old price: no line', () => {
    expect(line(row({ scraped_at: STALE }), 2500, [TOY])).toBeNull();
  });
  it('not in stock at Toycra: no line', () => {
    expect(line(row({ in_stock: false }), 2500, [TOY])).toBeNull();
  });
  it('no Toycra row: no line', () => {
    expect(line(null, 2500, [TOY])).toBeNull();
  });
  it('the MRP handed in is used: a price under the MRP is a discount, so no line', () => {
    expect(toycraCodeLine({ row: row({ price_inr: 2500 }), listedLowest: 2500, names: [TOY], mrp: 3000, now: NOW })).toBeNull();
  });
});
