import { describe, it, expect } from 'vitest';
import { planListPriceChanges, latestFullPrices, MAX_CORRECTION } from '../scripts/lib/list-price-check.mjs';

const set = (id: number, old: number | null, verified = true) => ({ id, set_number: `${id}-1`, lego_mrp_inr: old, mrp_verified: verified });

describe('weekly list-price check', () => {
  it('leaves a price that matches the full price unchanged', () => {
    const r = planListPriceChanges([set(1, 1000)], new Map([[1, 1000]]));
    expect(r.unchanged).toBe(1);
    expect(r.updates.length + r.listed.length).toBe(0);
  });

  it('corrects a difference of up to 15 percent', () => {
    const r = planListPriceChanges([set(1, 1000)], new Map([[1, 900]]));
    expect(r.updates).toEqual([{ id: 1, set_number: '1-1', old: 1000, next: 900, pct: 10 }]);
  });

  it('accepts a difference of exactly 15 percent as a correction', () => {
    expect(MAX_CORRECTION).toBe(0.15);
    const r = planListPriceChanges([set(1, 1000)], new Map([[1, 1150]]));
    expect(r.updates.length).toBe(1);
  });

  it('lists, and does not write, a difference above 15 percent', () => {
    const r = planListPriceChanges([set(1, 1000)], new Map([[1, 1160]]));
    expect(r.updates.length).toBe(0);
    expect(r.listed).toEqual([{ id: 1, set_number: '1-1', old: 1000, next: 1160, pct: 16 }]);
  });

  it('skips an unverified set, a set with no saved price, and a set with no current full price', () => {
    const r = planListPriceChanges(
      [set(1, 1000, false), set(2, null), set(3, 1000)],
      new Map([[1, 900], [2, 900]]),
    );
    expect(r.skipped).toBe(3);
    expect(r.updates.length + r.listed.length + r.unchanged).toBe(0);
  });

  it('keeps the newest in-stock LEGO.in row per set and ignores stale or empty rows', () => {
    const now = Date.parse('2026-12-24T00:00:00Z');
    const day = 24 * 3600 * 1000;
    const m = latestFullPrices([
      { set_id: 1, compare_at_price_inr: 1000, scraped_at: '2026-12-20T00:00:00Z' },
      { set_id: 1, compare_at_price_inr: 950, scraped_at: '2026-12-23T00:00:00Z' },
      { set_id: 2, compare_at_price_inr: 500, scraped_at: '2026-01-01T00:00:00Z' },
      { set_id: 3, compare_at_price_inr: null, scraped_at: '2026-12-23T00:00:00Z' },
    ], now, 14 * day);
    expect(m.get(1)).toBe(950);
    expect(m.has(2)).toBe(false);
    expect(m.has(3)).toBe(false);
  });
});
