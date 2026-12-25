import { describe, expect, it } from 'vitest';
import { cheapestFreshPrices, orderCheapestFirst } from '@/lib/compare-order';

const now = Date.parse('2026-12-25T06:00:00Z');
const fresh = new Date(now - 2 * 3600e3).toISOString();
const old = new Date(now - 200 * 3600e3).toISOString();

describe('Compare default list: cheapest first across every match', () => {
  it('takes the lowest fresh in-stock price per set and ignores old, out-of-stock and empty rows', () => {
    const m = cheapestFreshPrices([
      { set_id: 'a', price_inr: 900, scraped_at: fresh, in_stock: true },
      { set_id: 'a', price_inr: 500, scraped_at: fresh, in_stock: true },
      { set_id: 'b', price_inr: 100, scraped_at: old, in_stock: true },
      { set_id: 'c', price_inr: 100, scraped_at: fresh, in_stock: false },
      { set_id: 'd', price_inr: null, scraped_at: fresh, in_stock: true },
    ], now);
    expect([...m.entries()]).toEqual([['a', 500]]);
  });

  it('puts priced sets first, lowest first, and keeps search order for the rest', () => {
    const rows = ['x', 'y', 'z', 'w'].map((n) => ({ n }));
    const cheapest = new Map([['z', 20], ['y', 300], ['w', 20]]);
    expect(orderCheapestFirst(rows, cheapest).map((r) => r.n)).toEqual(['z', 'w', 'y', 'x']);
  });
});
