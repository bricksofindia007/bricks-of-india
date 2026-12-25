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
