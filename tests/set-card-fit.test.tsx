// Set cards: the labels stay on one line and the price row can wrap, so nothing runs over a card at 360 and 390 px.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BestPriceBadge, OnlyAtBadge, DealBadge } from '../src/components/ui/Badge';
import { SetCard } from '../src/components/sets/SetCard';

describe('card labels', () => {
  it('Best Price stays on one line', () => {
    expect(renderToStaticMarkup(<BestPriceBadge />)).toContain('whitespace-nowrap');
  });
  it('Only at <store> stays on one line and is cut, not wrapped, when the store name is long', () => {
    const html = renderToStaticMarkup(<OnlyAtBadge store="A Very Long Store Name Indeed" />);
    expect(html).toContain('whitespace-nowrap');
    expect(html).toContain('truncate');
  });
  it('the deal label stays on one line', () => {
    expect(renderToStaticMarkup(<DealBadge tier="deal" pct={20} />)).toContain('whitespace-nowrap');
  });
});

describe('set card price row', () => {
  const set = { id: '1', set_number: '75192', name: 'UCS Millennium Falcon', theme: 'Star Wars', year: 2017, pieces: 7541, age_range: '18+', image_url: null, lego_mrp_inr: 84999, mrp_verified: true } as any;
  const summary = { set_id: '75192', best_price_inr: 79999, best_store_ids: ['toycra', 'lego_in'], best_scraped_at: new Date().toISOString(), anchor_mrp_inr: 84999, discount_pct: 6, deal_tier: null, in_stock_store_count: 2 } as any;
  it('the price row may wrap, so Compare can go under the price when there is no room', () => {
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary} />);
    expect(html).toContain('flex flex-wrap items-center justify-between');
    expect(html).toContain('Compare →');
  });
});
