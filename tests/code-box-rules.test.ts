// Where the Toycra code shows (the rule for each page): the small box only where the code can be used on that row;
// a slim box under an article only when its text does not already hold the code; the code sentence once in the news answers.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { codeBoxShows } from '../src/lib/abhinav12';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');
const toycra = (over: Partial<{ price_inr: number | null; in_stock: boolean; mrp_inr: number | null; compare_at_price_inr: number | null }>) => ({
  store_id: 'toycra', price_inr: 2749, in_stock: true, mrp_inr: 2749, compare_at_price_inr: null, ...over,
});

describe('codeBoxShows: the small box', () => {
  it('shows on a full-price set Toycra has in stock, at 500 rupees or more', () => {
    expect(codeBoxShows(toycra({}))).toBe(true);
  });
  it('is not shown when Toycra has it out of stock', () => {
    expect(codeBoxShows(toycra({ in_stock: false }))).toBe(false);
  });
  it('is not shown on a set Toycra has reduced (listed below its MRP)', () => {
    expect(codeBoxShows(toycra({ price_inr: 2000, mrp_inr: 2749 }))).toBe(false);
  });
  it('is not shown when a compare-at price shows a discount', () => {
    expect(codeBoxShows(toycra({ price_inr: 2400, mrp_inr: null, compare_at_price_inr: 2749 }))).toBe(false);
  });
  it('is not shown under 500 rupees, or without a price, or at another store', () => {
    expect(codeBoxShows(toycra({ price_inr: 400, mrp_inr: null }))).toBe(false);
    expect(codeBoxShows(toycra({ price_inr: null }))).toBe(false);
    expect(codeBoxShows({ ...toycra({}), store_id: 'lego_in' })).toBe(false);
  });
});

describe('the pages follow the list', () => {
  it('the review page: no slim box; the small box sits under Toycra\'s price in the price box', () => {
    const src = read('src/app/reviews/[slug]/page.tsx');
    expect(src).not.toContain('variant="compact"');
    expect(src).toContain("store.id === 'toycra' && codeBoxShows(");
  });
  it('the compare page: no slim box', () => {
    expect(read('src/app/compare/page.tsx')).not.toContain('variant="compact"');
  });
  it('the set page: the small box is gated on the same rule', () => {
    expect(read('src/app/sets/[slug]/page.tsx')).toContain('isToycra && codeBoxShows(');
  });
  for (const [file, field] of [
    ['src/app/news/[slug]/page.tsx', 'article.content'],
    ['src/app/guides/[slug]/page.tsx', 'guide.content'],
    ['src/app/opinion/[slug]/page.tsx', 'post.content'],
    ['src/app/blog/[slug]/page.tsx', 'post.content'],
  ] as const) {
    it(`${file}: the slim box shows only when the text does not hold the code`, () => {
      expect(read(file)).toContain(`{!/ABHINAV12/.test(String(${field} ?? '')) && <ToycraDiscountBanner variant="compact" />}`);
    });
  }
  it('the news answers: the code sentence stands in one answer only, the "discount code" answer', () => {
    const src = read('src/app/news/[slug]/page.tsx');
    expect(src.split('AFFILIATE_NOTE').length - 1).toBe(2); // the import, and the one answer
    expect(src).toContain("a: `Yes. ${AFFILIATE_NOTE} This is an exclusive Bricks of India deal.`");
    expect(src).not.toContain("Amazon India and Flipkart also sell LEGO. ' + AFFILIATE_NOTE");
    expect(src).not.toContain("current best prices. ' + AFFILIATE_NOTE");
  });
});
