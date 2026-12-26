// Set cards: no cup or flame label; the two price lines; the price row may wrap, so nothing runs over a card at 360 and 390 px.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SetCard } from '../src/components/sets/SetCard';
import { storeName } from '../src/lib/price-summary';

const set = { id: '1', set_number: '75192', name: 'UCS Millennium Falcon', theme: 'Star Wars', year: 2017, pieces: 7541, age_range: '18+', image_url: null, lego_mrp_inr: 84999, mrp_verified: true } as any;
const fresh = () => new Date().toISOString();
const summary = (over: Record<string, unknown>) => ({
  set_id: '75192', best_price_inr: 70000, best_store_ids: ['lego_in'], best_scraped_at: fresh(), anchor_mrp_inr: 84999, discount_pct: 17.6, deal_tier: null, in_stock_store_count: 2, ...over,
}) as any;

describe('set card', () => {
  it('shows no cup or flame label', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({ deal_tier: 'hot' })} />);
    expect(html).not.toContain('Best Price');
    expect(html).not.toContain('Hot deal');
    expect(html).not.toContain('Only at Toycra');
  });
  it('line one: the price, the MRP struck through, and the percent off rounded down', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({})} />);
    expect(html).toContain('<s');
    expect(html).toContain('17% off');
  });
  it('line two names the one store that has it', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({ in_stock_store_count: 1 })} />);
    expect(html).toContain(`Only at ${storeName('lego_in')}`);
  });
  it('a tie is shown as the same price, never as cheapest', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({ best_store_ids: ['lego_in', 'toycra'] })} />);
    expect(html).toContain('Same price at');
    expect(html).not.toContain('Cheapest at');
  });
  it('a price past the limit shows no price line', () => {
    const old = new Date(Date.now() - 40 * 3600 * 1000).toISOString();
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({ best_scraped_at: old })} />);
    expect(html).not.toContain('Same price at');
    expect(html).not.toContain('Only at');
    expect(html).not.toContain('% off');
  });
  it('the price row may wrap, so Compare can go under the price when there is no room', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary({})} />);
    expect(html).toContain('flex flex-wrap items-center justify-between');
    expect(html).toContain('Compare →');
  });
});
