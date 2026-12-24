// A set page's prices come from the shared price index, not from its facts copy (24 Dec 2026).
import { describe, it, expect } from 'vitest';
import { assembleSetPagePrices, type PriceListRow, type SummaryListRow } from '@/lib/set-page-prices';
import { buildPriceIndex } from '@/lib/price-index';

const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-24T06:00:00Z');
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();

const price = (set_id: string, store_id: string, price_inr: number, hoursAgo = 1): PriceListRow => ({
  set_id,
  store_id,
  price_inr,
  in_stock: true,
  product_url: `https://${store_id}.example/${set_id}`,
  scraped_at: at(hoursAgo),
});
const summary = (set_id: string, best: number): SummaryListRow => ({ set_id, best_price_inr: best, anchor_mrp_inr: 1499, in_stock_store_count: 1, best_store_ids: ['toycra'] });
const ENABLED = new Set(['toycra', 'mybrickhouse']);
const index = (rows: PriceListRow[], sums: SummaryListRow[] = [], at = NOW) => buildPriceIndex(rows, sums, at);

describe('a price shows within the price clock, whatever the age of the facts copy', () => {
  it('a price that arrived an hour ago shows, whatever the facts copy holds', () => {
    const out = assembleSetPagePrices('76337', [], index([price('76337', 'toycra', 1499, 1)], [summary('76337', 1499)]), ENABLED);
    expect(out.store_prices).toHaveLength(1);
    expect(out.store_prices[0].price_inr).toBe(1499);
    expect(out.summary?.best_price_inr).toBe(1499);
  });
  it('an empty index shows no price (never a stale one from the facts)', () => {
    const out = assembleSetPagePrices('76337', [], index([], []), ENABLED);
    expect(out.store_prices).toEqual([]);
    expect(out.summary).toBeNull();
  });
});

describe('every read filters by the enabled stores', () => {
  it('a store switched off drops out of the set', () => {
    const out = assembleSetPagePrices('76337', [], index([price('76337', 'toycra', 1499), price('76337', 'lego_in', 1399)], [summary('76337', 1499)]), ENABLED);
    expect(out.store_prices.map((r) => r.store_id)).toEqual(['toycra']);
  });
  it('related sets keep only enabled stores too', () => {
    const out = assembleSetPagePrices('76337', ['42176'], index([price('42176', 'toycra', 999), price('42176', 'lego_in', 899)]), ENABLED);
    expect(out.related_prices.map((r) => r.store_id)).toEqual(['toycra']);
  });
});

describe('related sets get their own prices and summaries', () => {
  it('lists the related sets only', () => {
    const rows = [price('76337', 'toycra', 1499), price('42176', 'toycra', 999), price('99999', 'toycra', 1)];
    const sums = [summary('76337', 1499), summary('42176', 999), summary('99999', 1)];
    const out = assembleSetPagePrices('76337', ['42176'], index(rows, sums), ENABLED);
    expect(out.related_prices.map((r) => r.set_id)).toEqual(['42176']);
    expect(out.related_summaries.map((s) => s.set_id)).toEqual(['42176']);
    expect(out.store_prices.map((r) => r.set_id)).toEqual(['76337']);
  });
  it('a related set with no price row yields no related price', () => {
    const out = assembleSetPagePrices('76337', ['42176'], index([], []), ENABLED);
    expect(out.related_prices).toEqual([]);
  });
});

describe('the index', () => {
  it('looks a set up by its number without scanning the list', () => {
    const idx = index([price('76337', 'toycra', 1499), price('42176', 'toycra', 999), price('42176', 'mybrickhouse', 949)]);
    expect(idx.bySet.get('42176')?.map((r) => r.store_id)).toEqual(['toycra', 'mybrickhouse']);
    expect(idx.bySet.get('nope')).toBeUndefined();
  });
  it('the index keeps the time it was built with (the older list time)', () => {
    expect(index([], [], NOW - 2 * HOUR).at).toBe(NOW - 2 * HOUR);
  });
});

describe('the price row shape the page reads', () => {
  it('keeps the fields the set page reads', () => {
    const out = assembleSetPagePrices('76337', ['42176'], index([price('42176', 'toycra', 999)]), ENABLED);
    expect(Object.keys(out.related_prices[0]).sort()).toEqual(['in_stock', 'price_inr', 'product_url', 'scraped_at', 'set_id', 'store_id']);
  });
});
