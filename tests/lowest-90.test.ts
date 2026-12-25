import { describe, it, expect } from 'vitest';
import { lowestInNinetyDays, DAY_MS, STALE_MS, LOWEST_IN_90_DAYS } from '../src/lib/lowest-90';

// Now is day 200. The window is the last 90 days. A shop with a price since the window start has full coverage.
const NOW = 200 * DAY_MS;
const WINDOW_START = NOW - 90 * DAY_MS;
const FRESH = NOW - 60 * 60 * 1000; // scraped an hour ago

const full = (price: number, inStock: boolean | null = true) => [{ at: WINDOW_START - DAY_MS, price, inStock }];

describe('"Lowest in 90 days"', () => {
  it('the words are exactly these', () => {
    expect(LOWEST_IN_90_DAYS).toBe('Lowest in 90 days');
  });

  it('too little history: no tag', () => {
    const shops = { a: { changes: [{ at: NOW - 30 * DAY_MS, price: 1000, inStock: true }], current: { price: 1000, inStock: true, scrapedAt: FRESH } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });

  it('enough history and today equal to the lowest: tag', () => {
    const shops = { a: { changes: full(1000), current: { price: 1000, inStock: true, scrapedAt: FRESH } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual(['a']);
  });

  it('one rupee higher than the lowest: no tag', () => {
    const shops = { a: { changes: full(1000), current: { price: 1001, inStock: true, scrapedAt: FRESH } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });

  it('out of stock: no tag', () => {
    const shops = { a: { changes: full(1000), current: { price: 1000, inStock: false, scrapedAt: FRESH } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });

  it('an old price (scrape older than the limit): no tag', () => {
    const shops = { a: { changes: full(1000), current: { price: 1000, inStock: true, scrapedAt: NOW - STALE_MS - DAY_MS } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });

  it('two shops: the cheaper shop is compared with the lowest of all shops; the other is not tagged', () => {
    const shops = {
      a: { changes: [...full(900), { at: NOW - 10 * DAY_MS, price: 1000, inStock: true }], current: { price: 1000, inStock: true, scrapedAt: FRESH } }, // a was 900 until 10 days ago
      b: { changes: full(1000), current: { price: 1000, inStock: true, scrapedAt: FRESH } },
    };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
    const shops2 = {
      a: { changes: full(900), current: { price: 900, inStock: true, scrapedAt: FRESH } },
      b: { changes: full(1000), current: { price: 1000, inStock: true, scrapedAt: FRESH } },
    };
    expect(lowestInNinetyDays(shops2, NOW)).toEqual(['a']);
  });

  it('an unknown stock state inside the window blocks the tag', () => {
    const shops = { a: { changes: [{ at: WINDOW_START - DAY_MS, price: 1000, inStock: null }], current: { price: 1000, inStock: true, scrapedAt: FRESH } } };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });
});

import { lowestTagsFor } from '../src/lib/lowest-90';
describe('the tag from database rows', () => {
  const NOW = Date.parse('2026-12-25T06:00:00Z');
  const D = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  it('a shop with 90 days of history at the lowest price, fresh and in stock, is tagged', () => {
    const hist = [{ store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - 120 * D) }];
    const stores = [{ store_id: 'lego', price_inr: 1000, in_stock: true, scraped_at: iso(NOW - 3600_000) }];
    expect(lowestTagsFor(hist, stores, NOW)).toEqual(['lego']);
  });
  it('no history rows at all: no tag', () => {
    const stores = [{ store_id: 'lego', price_inr: 1000, in_stock: true, scraped_at: iso(NOW - 3600_000) }];
    expect(lowestTagsFor([], stores, NOW)).toEqual([]);
  });
  it('a price that is not the lowest of all shops is not tagged', () => {
    const hist = [
      { store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - 120 * D) },
      { store_id: 'toycra', price_inr: 900, in_stock: true, recorded_at: iso(NOW - 120 * D) },
    ];
    const stores = [
      { store_id: 'lego', price_inr: 1000, in_stock: true, scraped_at: iso(NOW - 3600_000) },
      { store_id: 'toycra', price_inr: 900, in_stock: true, scraped_at: iso(NOW - 3600_000) },
    ];
    expect(lowestTagsFor(hist, stores, NOW)).toEqual(['toycra']);
  });
});

import { readFileSync } from 'node:fs';
import { historyIsWhole, HISTORY_ROW_LIMIT } from '../src/lib/lowest-90';
describe('the tag: the five faults of the review', () => {
  const NOW = Date.parse('2026-12-25T06:00:00Z');
  const D = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const stores = [{ store_id: 'lego', price_inr: 1000, in_stock: true, scraped_at: iso(NOW - 3600_000) }];

  it('a full history read whose oldest row is inside the window gives no tag', () => {
    const rows = Array.from({ length: HISTORY_ROW_LIMIT }, (_, i) => ({ store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - (10 + i) * 3600_000) }));
    expect(historyIsWhole(rows, NOW)).toBe(false);
    expect(lowestTagsFor(rows, stores, NOW)).toEqual([]);
  });
  it('a full read whose oldest row is older than the window is whole: the tag can show', () => {
    const rows = [
      { store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - 200 * D) },
      ...Array.from({ length: HISTORY_ROW_LIMIT - 1 }, (_, i) => ({ store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - (10 + i) * 3600_000) })),
    ];
    expect(historyIsWhole(rows, NOW)).toBe(true);
    expect(lowestTagsFor(rows, stores, NOW)).toEqual(['lego']);
  });
  it('a switched-off shop does not count in "our lowest"', () => {
    const hist = [
      { store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - 120 * D) },
      { store_id: 'off-shop', price_inr: 900, in_stock: true, recorded_at: iso(NOW - 120 * D) },
    ];
    const st = [...stores, { store_id: 'off-shop', price_inr: 900, in_stock: true, scraped_at: iso(NOW - 3600_000) }];
    // with every shop enabled, the 900 shop is our lowest, so the 1000 shop is not tagged
    expect(lowestTagsFor(hist, st, NOW)).toEqual(['off-shop']);
    expect(lowestTagsFor(hist, st, NOW, new Set(['lego']))).toEqual(['lego']);
  });
  it('a change row without a price ends the old price: 50 priced days, not 90, so no tag', () => {
    // priced from the window start until 40 days ago; then a row without a price (the shop stopped listing); the current scrape still shows 1000
    const WS = NOW - 90 * D;
    const shops = {
      a: {
        changes: [
          { at: WS - D, price: 1000, inStock: true },
          { at: NOW - 40 * D, price: null, inStock: null },
        ],
        current: { price: 1000, inStock: true, scrapedAt: NOW - 3600_000 },
      },
    };
    expect(lowestInNinetyDays(shops, NOW)).toEqual([]);
  });
  it('a change row without a price: the 80 priced days before it still count, and the tag can hold', () => {
    const hist = [
      { store_id: 'lego', price_inr: 1000, in_stock: true, recorded_at: iso(NOW - 120 * D) },
      { store_id: 'lego', price_inr: null, in_stock: true, recorded_at: iso(NOW - 10 * D) },
    ];
    expect(lowestTagsFor(hist, [{ store_id: 'lego', price_inr: 1000, in_stock: true, scraped_at: iso(NOW - 3600_000) }], NOW)).toEqual(['lego']);
  });
  it('the badge sits inside the freshness check and the storage key is not doubled', () => {
    const page = readFileSync('src/app/sets/[slug]/page.tsx', 'utf8');
    const block = page.slice(page.indexOf('<FreshOnly scrapedAt={summary?.best_scraped_at}>'));
    expect(block.slice(0, block.indexOf('</FreshOnly>'))).toContain('<LowestIn90Badge />');
    expect(page).not.toContain("'set_price_side', 'set_price_side'");
    expect(page).toContain("['set_price_side', 'lowest-90', setNumber] : ['set_price_side', setNumber]");
  });
});
