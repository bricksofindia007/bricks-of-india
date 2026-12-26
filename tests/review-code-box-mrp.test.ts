// The code box decides on the same MRP on the review page and the set page (order 89, amendment 8, 1),
// and the review question takes the year of today (amendment 8, 2).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { codeBoxShows } from '../src/lib/abhinav12';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');

describe('the code box on the review and set pages', () => {
  // 76917: Toycra lists it at 2,749; the catalogue's out-of-date MRP is 2,999, the MRP we show is 2,749.
  const row = { store_id: 'toycra', price_inr: 2749, in_stock: true };
  it('the MRP we show (2,749) gives the box', () => {
    expect(codeBoxShows({ ...row, mrp_inr: 2749 })).toBe(true);
  });
  it('the catalogue MRP (2,999) would wrongly hide it, so the review page must not use it', () => {
    expect(codeBoxShows({ ...row, mrp_inr: 2999 })).toBe(false);
  });
  it('the review page passes the anchor MRP the set page uses', () => {
    const review = read('src/app/reviews/[slug]/page.tsx');
    expect(review).toContain('codeBoxShows({ ...sp, mrp_inr: anchorMrp })');
    expect(review).not.toContain('mrp_inr: set?.lego_mrp_inr');
    expect(read('src/lib/review-prices.ts')).toContain('anchorMrp: ');
    expect(read('src/lib/review-prices.ts')).toContain('anchor_mrp_inr');
  });
  it('the set page decides with the same field', () => {
    expect(read('src/app/sets/[slug]/page.tsx')).toContain('codeBoxShows({ ...sp, mrp_inr: anchorMrp })');
  });
  it('the review question takes the year of today, not a typed year', () => {
    const review = read('src/app/reviews/[slug]/page.tsx');
    expect(review).toContain('worth buying in India in ${titleYear()}?');
    expect(review).not.toMatch(/worth buying in India in 20\d\d/);
  });
});
