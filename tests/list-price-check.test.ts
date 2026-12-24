import { describe, it, expect } from 'vitest';
import { planListPriceChanges, latestFullPrices, fullPriceOf, MAX_CORRECTION } from '../scripts/lib/list-price-check.mjs';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const DAY = 24 * 3600 * 1000;
const fresh = '2026-12-23T00:00:00Z';
const set = (id: string, number: string, old: number | null, verified = true) => ({ id, set_number: number, lego_mrp_inr: old, mrp_verified: verified });
const row = (set_id: string, compare: number | null, price: number | null, scraped = fresh, in_stock = true) =>
  ({ set_id, compare_at_price_inr: compare, price_inr: price, scraped_at: scraped, in_stock });

describe('full price', () => {
  it('uses compare_at when present, else price (a set not on sale)', () => {
    expect(fullPriceOf(row('1', 1000, 800))).toBe(1000);
    expect(fullPriceOf(row('1', null, 800))).toBe(800);
    expect(fullPriceOf(row('1', null, null))).toBe(null);
  });
});

describe('matching by set number, not internal id', () => {
  it('a set whose internal id differs from its set number is matched by the number', () => {
    const sets = [set('uuid-aaa', '21350', 1000)];
    const prices = latestFullPrices([row('21350', 1000, 900)], NOW, 14 * DAY);
    const r = planListPriceChanges(sets, prices, { storeSetNumbers: new Set(['21350']) });
    expect(r.matched).toBe(1);
    expect(r.unchanged).toBe(1);
  });

  it('a set on sale is compared with its full price (compare_at), not the sale price', () => {
    const sets = [set('u1', '10309', 1200)];
    const prices = latestFullPrices([row('10309', 1200, 900)], NOW, 14 * DAY);
    const r = planListPriceChanges(sets, prices, { storeSetNumbers: new Set(['10309']) });
    expect(r.unchanged).toBe(1);
    expect(r.updates.length + r.listed.length).toBe(0);
  });

  it('a set not on sale uses its price', () => {
    const sets = [set('u2', '75192', 800)];
    const prices = latestFullPrices([row('75192', null, 800)], NOW, 14 * DAY);
    const r = planListPriceChanges(sets, prices, { storeSetNumbers: new Set(['75192']) });
    expect(r.unchanged).toBe(1);
  });
});

describe('weekly list-price rule', () => {
  it('corrects a difference of up to 15 percent', () => {
    const r = planListPriceChanges([set('1', '1-1', 1000)], new Map([['1-1', 900]]));
    expect(r.updates).toEqual([{ id: '1', set_number: '1-1', old: 1000, next: 900, pct: 10 }]);
  });

  it('accepts exactly 15 percent as a correction', () => {
    expect(MAX_CORRECTION).toBe(0.15);
    expect(planListPriceChanges([set('1', '1-1', 1000)], new Map([['1-1', 1150]])).updates.length).toBe(1);
  });

  it('lists, and does not write, a difference above 15 percent', () => {
    const r = planListPriceChanges([set('1', '1-1', 1000)], new Map([['1-1', 1160]]));
    expect(r.updates.length).toBe(0);
    expect(r.listed).toEqual([{ id: '1', set_number: '1-1', old: 1000, next: 1160, pct: 16 }]);
  });

  it('skips an unverified set and a set with no current price', () => {
    const r = planListPriceChanges([set('1', '1-1', 1000, false), set('2', '2-2', null), set('3', '3-3', 1000)], new Map([['1-1', 900], ['2-2', 900]]), { minShare: 0, storeSetNumbers: new Set(['1-1', '2-2', '3-3']) });
    expect(r.skipped).toBe(3);
    expect(r.updates.length + r.listed.length + r.unchanged).toBe(0);
  });

  it('stops when fewer than a third of all verified sets are matched', () => {
    const sets = [set('1', '1-1', 1000), set('2', '2-2', 1000), set('3', '3-3', 1000), set('4', '4-4', 1000)];
    expect(() => planListPriceChanges(sets, new Map([['1-1', 1000]]), { storeSetNumbers: new Set(['1-1', '2-2']) })).toThrow(/stopped/);
  });

  it('an empty match (no key matches anything) stops with an error, not a success', () => {
    const sets = [set('1', '1-1', 1000), set('2', '2-2', 1000)];
    expect(() => planListPriceChanges(sets, new Map(), { storeSetNumbers: new Set(['9-9']) })).toThrow(/stopped/);
  });

  it('an empty store list stops with an error', () => {
    const sets = [set('1', '1-1', 1000)];
    expect(() => planListPriceChanges(sets, new Map(), { storeSetNumbers: new Set() })).toThrow(/store price list is empty/);
  });

  it('today\'s shape passes: 839 verified, 505 matched, 505 unchanged', () => {
    const sets = [];
    const prices = new Map<string, number>();
    const store = new Set<string>();
    for (let i = 0; i < 839; i += 1) {
      const number = `N${i}`;
      sets.push(set(`u${i}`, number, 1000));
      if (i < 505) { prices.set(number, 1000); store.add(number); }
    }
    for (let i = 505; i < 839; i += 1) store.add(`N${i}`); // rows exist but carry no current price
    const r = planListPriceChanges(sets, prices, { storeSetNumbers: store });
    expect(r.verifiedAll).toBe(839);
    expect(r.matched).toBe(505);
    expect(r.unchanged).toBe(505);
    expect(r.updates.length).toBe(0);
    expect(r.listed.length).toBe(0);
  });

  it('keeps the newest in-stock row per set number and ignores stale, empty and out-of-stock rows', () => {
    const m = latestFullPrices([
      row('1', 1000, null, '2026-12-20T00:00:00Z'),
      row('1', 950, null, '2026-12-23T00:00:00Z'),
      row('2', 500, null, '2026-01-01T00:00:00Z'),
      row('3', null, null, '2026-12-23T00:00:00Z'),
      row('4', 700, null, '2026-12-23T00:00:00Z', false),
    ], NOW, 14 * DAY);
    expect(m.get('1')).toBe(950);
    expect(m.has('2')).toBe(false);
    expect(m.has('3')).toBe(false);
    expect(m.has('4')).toBe(false);
  });
});
