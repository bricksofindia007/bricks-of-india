// Order 79: the Sets cards get their own store rows (the code line shows on Sets too, with no new read);
// the four big home cards show the price at its former size; their grey line names no store.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SetCard } from '../src/components/sets/SetCard';
import { HomeDeals } from '../src/components/home/HomeDeals';
import { rowsBySet } from '../src/lib/set-price-rows';
import { storeName } from '../src/lib/price-summary';

const NOW = new Date().toISOString();
const TOY = storeName('toycra');
const LEGO = storeName('lego_in');

describe('Sets page: each card gets its own store rows', () => {
  const rows = [
    { set_id: '75192', store_id: 'lego_in', price_inr: 2500, in_stock: true, scraped_at: NOW, product_url: null, compare_at_price_inr: null },
    { set_id: '75192', store_id: 'toycra', price_inr: 2500, in_stock: true, scraped_at: NOW, product_url: null, compare_at_price_inr: null },
    { set_id: '10001', store_id: 'toycra', price_inr: 999, in_stock: true, scraped_at: NOW, product_url: null, compare_at_price_inr: null },
  ];
  const map = rowsBySet(rows);

  it('groups the rows by set, with nothing lost', () => {
    expect(map.get('75192')?.length).toBe(2);
    expect(map.get('10001')?.length).toBe(1);
    expect(map.get('99999')).toBeUndefined();
  });

  it('a Sets card with a Toycra row shows the code line', () => {
    const set = { id: '1', set_number: '75192', name: 'Falcon', theme: 'Star Wars', year: 2017, pieces: 7541, age_range: null, image_url: null, lego_mrp_inr: null, mrp_verified: false, prices: map.get('75192') } as any;
    const summary = { set_id: '75192', best_price_inr: 2500, best_store_ids: ['lego_in', 'toycra'], best_scraped_at: NOW, anchor_mrp_inr: null, discount_pct: null, deal_tier: null, in_stock_store_count: 2 } as any;
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary} />);
    expect(html).toContain('with ABHINAV12');
    expect(html).toContain(`at ${TOY} with ABHINAV12`);
  });

  it('a Sets card with no rows shows no code line', () => {
    const set = { id: '2', set_number: '10001', name: 'X', theme: 'City', year: 2020, pieces: 10, age_range: null, image_url: null, lego_mrp_inr: null, mrp_verified: false, prices: [] } as any;
    const summary = { set_id: '10001', best_price_inr: 999, best_store_ids: ['lego_in'], best_scraped_at: NOW, anchor_mrp_inr: null, discount_pct: null, deal_tier: null, in_stock_store_count: 1 } as any;
    const html = renderToStaticMarkup(<SetCard set={set} summary={summary} />);
    expect(html).not.toContain('ABHINAV12');
  });
});

describe('home cards', () => {
  const sets = Array.from({ length: 8 }, (_, i) => ({
    id: `s${i}`, set_number: `2000${i}`, name: `Icons ${i}`, theme: 'Icons', year: 2026, pieces: 799, image_url: null,
  }));
  const summaries = new Map(sets.map((s, i) => [s.set_number, {
    set_id: s.set_number, anchor_mrp_inr: 1000 + i, best_price_inr: 900, best_store_ids: ['lego_in'],
    best_scraped_at: NOW, in_stock_store_count: 1, discount_pct: 10, deal_tier: 'deal',
  } as any]));
  const html = renderToStaticMarkup(<HomeDeals sets={sets as any} summaries={summaries as any} />);

  it('the four big cards show the price at its former size in the heading font', () => {
    expect((html.match(/font-heading text-boi-navy text-2xl sm:text-3xl/g) ?? []).length).toBe(4);
  });

  it('the short list keeps its small price', () => {
    expect((html.match(/text-2xl sm:text-3xl/g) ?? []).length).toBe(4);
  });

  it('the grey line on the big cards names no store', () => {
    expect(html).toContain('Icons, 799 pieces');
    expect(html).not.toContain(`Icons, 799 pieces, ${LEGO}`);
    expect(html).not.toMatch(/799 pieces, [^<]*LEGO/);
  });

  it('the store is still named on line two', () => {
    expect(html).toContain(`Only at ${LEGO}`);
  });
});
