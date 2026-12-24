// The longest age of a shown price stays under 48 hours on every price page (23 Dec 2026).
// Age = scrape gap + the copies that hold the price + the edge time of the page + the memory window.
// Copies that feed each other (one reads another's stored result) add up; separate copies on one page take the largest.
// Edge times are read from the worker's own route classes, so a change there shows here.
// Production is the no-storage build: a page's price copy that is read again each hour (set page, reviews) is 1 h (NO_STORAGE_PRICE_MEMORY_SECONDS).
import { describe, it, expect } from 'vitest';
import { SCRAPE_INTERVAL_HOURS, PRICE_MEMORY_HOURS, PRICE_BOUND_HOURS, NO_STORAGE_PRICE_MEMORY_SECONDS } from '@/lib/price-freshness';
import { LIST_CLOCKS, HOUR_MS } from '@/lib/kv-list-cache';
import { THEME_INDEX_MAX_AGE_MS } from '@/lib/theme-index-cache';
import { routeClass, SETS_LIST_STALE_WINDOW_SECONDS } from '../worker/edge-cache';

const h = (ms: number) => ms / HOUR_MS;
const sec = (s: number) => s / 3600;

type Page = { page: string; edgeSeconds: number; chains: number[][] };

const PAGES: Page[] = [
  // Home: its deal prices come from the deals copy (4 h); the home copy (1 h) holds no price.
  { page: '/', edgeSeconds: routeClass('/').ttl, chains: [[h(LIST_CLOCKS.deals)], [h(LIST_CLOCKS.home)]] },
  { page: '/deals', edgeSeconds: routeClass('/deals').ttl, chains: [[h(LIST_CLOCKS.deals)]] },
  // /sets list: the stored copy is served up to 6 h more while a fresh one loads (the stale window).
  { page: '/sets', edgeSeconds: routeClass('/sets').ttl + SETS_LIST_STALE_WINDOW_SECONDS, chains: [[h(LIST_CLOCKS.priceList)]] },
  // Set page (24 Dec 2026): the facts copy holds no price. Every price comes from the shared price list or the shared summary
  // list, both on the 4-hour clock, read in parallel: the longer of the two counts once.
  { page: '/sets/[slug]', edgeSeconds: routeClass('/sets/x').ttl, chains: [[h(LIST_CLOCKS.priceList)], [h(LIST_CLOCKS.priceList)]] },
  // Price drops: the price list copy (4 h) feeds the computed copy (4 h), so they add up: 24 + 8 + 12 + 1 = 45.
  { page: '/lab/price-drops', edgeSeconds: routeClass('/lab/price-drops').ttl, chains: [[h(LIST_CLOCKS.priceList), h(LIST_CLOCKS.priceDrops)]] },
  { page: '/reviews/[slug]', edgeSeconds: routeClass('/reviews/x').ttl, chains: [[sec(NO_STORAGE_PRICE_MEMORY_SECONDS)]] },
  { page: '/reviews', edgeSeconds: routeClass('/reviews').ttl, chains: [[h(LIST_CLOCKS.reviews)]] },
  { page: '/news', edgeSeconds: routeClass('/news').ttl, chains: [[h(LIST_CLOCKS.news)]] },
  // Upcoming sets: the list copy (1 h, holds the price summary) on the hourly edge: 24 + 1 + 1 + 1 = 27.
  { page: '/upcoming-sets', edgeSeconds: routeClass('/upcoming-sets').ttl, chains: [[h(LIST_CLOCKS.upcomingSets)]] },
  // Theme pages: the theme's copy (6 h) reads the shared price list (4 h), so they add up: 24 + 10 + 12 + 1 = 47.
  { page: '/themes/[theme]', edgeSeconds: routeClass('/themes/x').ttl, chains: [[h(THEME_INDEX_MAX_AGE_MS), h(LIST_CLOCKS.priceList)]] },
  // 24 Dec 2026: every page type that shows a price takes it from the one shared price list (4 h) or the summary list (same clock).
  // Review: the store prices come from the price list; the stock history is its own copy on the same clock.
  { page: '/reviews/[slug] (prices)', edgeSeconds: routeClass('/reviews/x').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  // Wishlist: summaries from the summary list (4 h); the set rows hold no price.
  { page: '/wishlist/[sets]', edgeSeconds: routeClass('/wishlist/x').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  // Compare: prices from the shared price list (4 h); the search list and set rows hold no price (24 h, not a term).
  { page: '/compare', edgeSeconds: routeClass('/compare').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  { page: '/lab/budget-calculator', edgeSeconds: routeClass('/lab/budget-calculator').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  { page: '/lab/retiring-soon', edgeSeconds: routeClass('/lab/retiring-soon').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  { page: '/lab/deals', edgeSeconds: routeClass('/lab/deals').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  { page: '/minifig-hq', edgeSeconds: routeClass('/minifig-hq').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  { page: '/lab/cmf-tracker', edgeSeconds: routeClass('/lab/cmf-tracker').ttl, chains: [[h(LIST_CLOCKS.priceList)]] },
  // Brick-Mas Bash: the sale rows of the current clock hour (one shared copy of 1 h).
  { page: '/brickmas-bash', edgeSeconds: routeClass('/brickmas-bash').ttl, chains: [[1]] },
];

describe('the 48-hour bound holds for every new price page type', () => {
  it('each of them has a line, and none goes above 48 hours', () => {
    for (const name of ['/reviews/[slug] (prices)', '/wishlist/[sets]', '/compare', '/lab/budget-calculator', '/lab/retiring-soon', '/lab/deals', '/minifig-hq', '/lab/cmf-tracker', '/brickmas-bash']) {
      const p = PAGES.find((x) => x.page === name)!;
      expect(p, name).toBeDefined();
      expect(worstHours(p), name).toBeLessThan(PRICE_BOUND_HOURS);
    }
  });
});

function worstHours(p: Page): number {
  const copies = Math.max(...p.chains.map((chain) => chain.reduce((a, b) => a + b, 0)));
  return SCRAPE_INTERVAL_HOURS + copies + sec(p.edgeSeconds) + PRICE_MEMORY_HOURS;
}

describe('longest age of a shown price, per price page', () => {
  for (const p of PAGES) {
    it(`${p.page}: under ${PRICE_BOUND_HOURS} h (edge ${sec(p.edgeSeconds)} h, copies ${JSON.stringify(p.chains)})`, () => {
      expect(worstHours(p)).toBeLessThan(PRICE_BOUND_HOURS);
    });
  }

  it('price drops: 24 + 4 + 4 + 12 + 1 = 45 h, the real edge time of the page', () => {
    const p = PAGES.find((x) => x.page === '/lab/price-drops')!;
    expect(sec(p.edgeSeconds)).toBe(12);
    expect(worstHours(p)).toBe(45);
  });

  it('the nested copies on price drops are added, not taken as the largest', () => {
    const p = PAGES.find((x) => x.page === '/lab/price-drops')!;
    expect(p.chains[0]).toEqual([4, 4]);
  });

  it('the sets list edge time includes its stale window (12 + 6 h)', () => {
    expect(sec(PAGES.find((x) => x.page === '/sets')!.edgeSeconds)).toBe(18);
  });

  it('the price copies themselves are 4 h or less', () => {
    expect(h(LIST_CLOCKS.deals)).toBeLessThanOrEqual(4);
    expect(h(LIST_CLOCKS.priceList)).toBeLessThanOrEqual(4);
    expect(h(LIST_CLOCKS.priceDrops)).toBeLessThanOrEqual(4);
  });

  it('the sets order carries no prices: 24 h', () => {
    expect(h(LIST_CLOCKS.setsOrder)).toBe(24);
  });
});
