import { describe, expect, it } from 'vitest';
import { buildItemListSchema } from '@/lib/schemas';

describe('theme list schema: only priced sets are products (I-N28)', () => {
  it('a set without a shop price is a Thing, not a Product', () => {
    const s: any = buildItemListSchema('Art', 2, [
      { name: 'Priced', set_number: '31200', image_url: null, bestPrice: { price_inr: 4999, buy_url: 'https://x.example' } },
      { name: 'Unpriced', set_number: '31201', image_url: null, bestPrice: null },
    ]);
    const [a, b] = s.itemListElement.map((e: any) => e.item);
    expect(a['@type']).toBe('Product');
    expect(a.offers.price).toBe(4999);
    expect(b['@type']).toBe('Thing');
    expect(b.offers).toBeUndefined();
    expect(b.productID).toBeUndefined();
    expect(b.name).toBe('Unpriced');
  });
});
