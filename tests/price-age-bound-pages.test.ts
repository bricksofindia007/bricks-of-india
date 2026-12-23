// The longest age of a shown price stays under 48 hours on every price page (23 Dec 2026).
// A shown price is at most: scrape gap + the shared copy that holds it + the edge copy + the memory window.
import { describe, it, expect } from 'vitest';
import { SCRAPE_INTERVAL_HOURS, EDGE_COPY_MAX_HOURS, PRICE_MEMORY_HOURS, PRICE_BOUND_HOURS } from '@/lib/price-freshness';
import { LIST_CLOCKS, HOUR_MS } from '@/lib/kv-list-cache';

const hours = (ms: number) => ms / HOUR_MS;

// Every page that shows a price (the sitemap shows no price: it lists links only, so it is not here), with the copies that can hold that price (the largest clock among them).
const PRICE_PAGES: Record<string, number[]> = {
  '/': [hours(LIST_CLOCKS.home), hours(LIST_CLOCKS.deals)],          // home copy (no prices of its own) and deals copy
  '/deals': [hours(LIST_CLOCKS.deals)],
  '/sets': [hours(LIST_CLOCKS.priceList)],
  '/lab/price-drops': [hours(LIST_CLOCKS.priceDrops), hours(LIST_CLOCKS.priceList)],
  '/reviews': [hours(LIST_CLOCKS.reviews)],
  '/news': [hours(LIST_CLOCKS.news)],
};

describe('longest age of a shown price, per price page', () => {
  for (const [page, copies] of Object.entries(PRICE_PAGES)) {
    it(`${page}: scrape + its longest copy + edge copy + memory stays under 48 h`, () => {
      const copyHours = Math.max(...copies);
      const worst = SCRAPE_INTERVAL_HOURS + copyHours + EDGE_COPY_MAX_HOURS + PRICE_MEMORY_HOURS;
      expect(worst).toBeLessThan(PRICE_BOUND_HOURS);
    });
  }

  it('the price copies themselves are 4 h or less (the bound leaves no room for more)', () => {
    expect(hours(LIST_CLOCKS.deals)).toBeLessThanOrEqual(4);
    expect(hours(LIST_CLOCKS.priceList)).toBeLessThanOrEqual(4);
    expect(hours(LIST_CLOCKS.priceDrops)).toBeLessThanOrEqual(4);
  });

  it('the sets order carries no prices: 24 h', () => {
    expect(hours(LIST_CLOCKS.setsOrder)).toBe(24);
  });
});
