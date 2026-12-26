// The Toycra code box (order 89, amendment 6): the sentence "ABHINAV12 gets you 12% off" is gone, the box holds "12%" once
// in every variant, and a set page holds the box once, in Toycra's own row.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { ToycraDiscountBanner } from '../src/components/ui/ToycraDiscountBanner';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('the Toycra code box', () => {
  for (const variant of ['full', 'compact', 'inline'] as const) {
    it(`the ${variant} box holds 12% once and not the old sentence`, () => {
      const html = renderToStaticMarkup(<ToycraDiscountBanner variant={variant} />);
      expect(count(html, '12%')).toBe(1);
      expect(html).not.toContain('gets you');
      expect(html).toContain('It’s not a fortune.');
    });
  }
  it('the full box keeps its first line word for word', () => {
    expect(renderToStaticMarkup(<ToycraDiscountBanner variant="full" />)).toContain('Your wallet can handle it.');
  });
});

describe('the set page holds the box once, in Toycra\'s row', () => {
  const src = read('src/app/sets/[slug]/page.tsx');
  it('one use of the box on the page, inside the store-row map', () => {
    expect(src.split('<ToycraDiscountBanner').length - 1).toBe(1);
    expect(src.indexOf('<ToycraDiscountBanner')).toBeGreaterThan(src.indexOf('orderedStores.map'));
  });
  it('the slim box below the block is gone', () => {
    expect(src).not.toContain('variant="compact"');
  });
});
