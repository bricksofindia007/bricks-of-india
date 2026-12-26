// HomeDeals: all eight deals show the MRP struck through, on phones and in the short list too; the price line wraps.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HomeDeals } from '../src/components/home/HomeDeals';

const sets = Array.from({ length: 8 }, (_, i) => ({
  id: `s${i}`, set_number: `1000${i}`, name: `Set ${i}`, theme: 'City', year: 2026, pieces: 500, image_url: null,
}));
const summaries = new Map(sets.map((s, i) => [s.set_number, {
  set_id: s.set_number, anchor_mrp_inr: 2000 + i, best_price_inr: 1500, best_store_ids: ['lego_in'],
  best_scraped_at: new Date().toISOString(), in_stock_store_count: 1, discount_pct: 25, deal_tier: 'deal',
} as any]));

describe('HomeDeals', () => {
  const html = renderToStaticMarkup(<HomeDeals sets={sets as any} summaries={summaries as any} />);

  it('the MRP is in the page for all eight deals', () => {
    expect((html.match(/<s /g) ?? []).length).toBe(8);
  });

  it('the MRP is not hidden on phones', () => {
    expect(html).not.toContain('hidden sm:inline');
  });

  it('the cards and the short list both render the percent off', () => {
    expect((html.match(/25% off/g) ?? []).length).toBe(8);
  });
});
