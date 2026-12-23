// Shared wishlist links (order 1520, fixed 23 Dec 2026): a comma sent as %2C opens the same list, and the page itself works.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseWishlistSegment } from '../src/lib/wishlist-share';

const loadWishlistSets = vi.fn();
vi.mock('@/lib/wishlist-sets', () => ({ loadWishlistSets: (...a: unknown[]) => loadWishlistSets(...a) }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next/image', () => ({ default: (p: { alt: string; src: string }) => createElement('img', { alt: p.alt, src: p.src }) }));
const buildMetadata = vi.fn((x: unknown) => x);
vi.mock('@/lib/metadata', () => ({ buildMetadata: (x: unknown) => buildMetadata(x) }));

import SharedWishlistPage, { generateMetadata } from '../src/app/wishlist/[sets]/page';

const SETS = [
  { set_number: '854328', name: 'Dumbo Key Chain', image_url: null, price: null },
  { set_number: '854331', name: 'Dragonborn Paladin Key Chain', image_url: null, price: 499 },
];

beforeEach(() => {
  loadWishlistSets.mockReset();
  buildMetadata.mockClear();
});

describe('reading the address', () => {
  it('a plain comma and an encoded comma give the same set numbers', () => {
    expect(parseWishlistSegment('854328,854331')).toEqual(['854328', '854331']);
    expect(parseWishlistSegment('854328%2C854331')).toEqual(['854328', '854331']);
    expect(parseWishlistSegment('854328%2c854331')).toEqual(['854328', '854331']);
  });

  it('a bad encoding counts as no sets, and never throws', () => {
    expect(() => parseWishlistSegment('854328%E0%A4%A')).not.toThrow();
    expect(parseWishlistSegment('854328%E0%A4%A')).toEqual([]);
  });

  it('a five-set list works in either form', () => {
    const five = ['10001', '10002', '10003', '10004', '10005'];
    expect(parseWishlistSegment(five.join('%2C'))).toEqual(five);
    expect(parseWishlistSegment(five.join(','))).toEqual(five);
  });
});

describe('the page, called the way Next calls it', () => {
  it('an encoded two-set address renders both sets, with the count line', async () => {
    loadWishlistSets.mockResolvedValue(SETS);
    const el = await SharedWishlistPage({ params: Promise.resolve({ sets: '854328%2C854331' }) });
    expect(loadWishlistSets).toHaveBeenCalledWith(['854328', '854331']);
    const html = renderToStaticMarkup(el);
    expect(html).toContain('2 sets');
    expect(html).toContain('Dumbo Key Chain');
    expect(html).toContain('Dragonborn Paladin Key Chain');
  });

  it('a plain two-set address renders the same page', async () => {
    loadWishlistSets.mockResolvedValue(SETS);
    const el = await SharedWishlistPage({ params: Promise.resolve({ sets: '854328,854331' }) });
    expect(renderToStaticMarkup(el)).toContain('2 sets');
  });

  it('a bad encoding shows the not-found page and does not read the catalogue', async () => {
    await expect(SharedWishlistPage({ params: Promise.resolve({ sets: '%E0%A4%A' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(loadWishlistSets).not.toHaveBeenCalled();
  });

  it('the page address in its metadata has one form, the comma, for either input', async () => {
    await generateMetadata({ params: Promise.resolve({ sets: '854328%2C854331' }) });
    await generateMetadata({ params: Promise.resolve({ sets: '854328,854331' }) });
    expect(buildMetadata).toHaveBeenCalledTimes(2);
    for (const call of buildMetadata.mock.calls) {
      expect((call[0] as { path: string }).path).toBe('/wishlist/854328,854331');
    }
  });
});
