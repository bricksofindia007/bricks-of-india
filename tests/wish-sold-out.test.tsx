// The wishlist line for a set that is only sold out in India.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WishPrice } from '@/app/my/PriceNotes';

const base = { priceReady: true, price: null, storeIds: null, storeNames: {} };

describe('the wishlist line for a set only sold out', () => {
  it('shows the sold-out sentence with the set\'s own MRP', () => {
    const out = renderToStaticMarkup(<WishPrice {...base} soldOut mrp={6399} />);
    expect(out).toContain('Sold out in India right now. MRP ₹6,399.');
    expect(out).not.toContain('No Indian price yet');
  });
  it('without a known MRP it shows the sold-out sentence alone', () => {
    const out = renderToStaticMarkup(<WishPrice {...base} soldOut mrp={null} />);
    expect(out).toContain('Sold out in India right now.');
    expect(out).not.toContain('MRP');
  });
  it('a set with no Indian listing at all keeps the old line', () => {
    const out = renderToStaticMarkup(<WishPrice {...base} soldOut={false} mrp={6399} />);
    expect(out).toContain('No Indian price yet');
  });
  it('a set with a price shows the price, not the sold-out line', () => {
    const out = renderToStaticMarkup(<WishPrice {...base} price={5999} soldOut storeIds={['s1']} storeNames={{ s1: 'Shop' }} />);
    expect(out).not.toContain('Sold out');
  });
});
