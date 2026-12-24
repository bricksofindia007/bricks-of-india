import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { bannerSale } from '@/lib/sale-hub';
import { SALE_START_MS, SALE_END_MS } from '@/lib/brickmas-bash';
import { FEATURE_FLAGS } from '@/lib/feature-flags';

const src = (p: string) => readFileSync(p, 'utf8');

describe('links a visitor can find', () => {
  it('the sale banner leads to the sale page for exactly the sale days', () => {
    expect(bannerSale(new Date(SALE_START_MS - 1))).toBeNull();
    expect(bannerSale(new Date(SALE_START_MS))?.slug).toBe('brickmas-bash');
    expect(bannerSale(new Date(SALE_END_MS - 1))?.slug).toBe('brickmas-bash');
    expect(bannerSale(new Date(SALE_END_MS))).toBeNull();
    expect(FEATURE_FLAGS.brickmasBashPage).toBe(true);
  });
  it('the line after a heart leads to a page that is on', () => {
    expect(src('src/components/saved/SaveButtons.tsx')).toContain("href={FEATURE_FLAGS.myCollectionPage ? '/my' : '/wishlist'}");
    expect(FEATURE_FLAGS.myCollectionPage || FEATURE_FLAGS.guestWishlistPage).toBe(true);
  });
  it('the footer links to the wishlist', () => {
    expect(src('src/components/layout/Footer.tsx')).toContain("href: '/wishlist'");
  });
});
