// Parser tests on an invented two-tile listing sample (tests/fixtures/listing-page-sample.html).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { firstCryPublicPrice, validateListing } from '../scripts/lib/scraper-contract.mjs';
import { splitFirstCryTiles, parseFirstCryTile, parseFirstCryPage, firstCryStock } from '../scripts/lib/firstcry-listing.mjs';

const fixture = readFileSync(join(__dirname, 'fixtures', 'listing-page-sample.html'), 'utf8');
const [tile1, tile2] = splitFirstCryTiles(fixture);

describe('public price', () => {
  it('reads the sale price with the decimal kept, not the regular price', () => {
    expect(firstCryPublicPrice(tile1)).toBe(1234.5);
    expect(firstCryPublicPrice(tile1)).not.toBe(1500);
  });
  it('the club price never wins', () => {
    expect(firstCryPublicPrice(tile1)).not.toBe(1100);
  });
  it('still reads the older synthetic markup', () => {
    expect(firstCryPublicPrice('<span class="rupee fw lft">2975.07</span><div class="club-block">Club Price: <span>2911.09</span></div>')).toBe(2975.07);
  });
});

describe('tile split and fields', () => {
  it('a page splits into one tile per list_block', () => {
    expect(splitFirstCryTiles(fixture)).toHaveLength(2);
  });
  it('reads pid, name and an https product URL', () => {
    const l = parseFirstCryTile(tile1);
    expect(l.pid).toBe('100001');
    expect(l.name).toContain('90001');
    expect(l.url).toBe('https://shop.example.test/lego/sample-brick-box-90001/100001/product-detail');
  });
});

describe('stock: explicit or dropped', () => {
  it('ADD TO CART with no Notify Me is in stock', () => {
    expect(firstCryStock(tile1)).toBe(true);
  });
  it('Notify Me beside ADD TO CART is not explicit, so the listing is dropped', () => {
    expect(firstCryStock(tile2)).toBeNull();
    expect(validateListing(parseFirstCryTile(tile2))).toContain('stock_not_explicit');
  });
  it('Out of Stock text gives false', () => {
    expect(firstCryStock(tile1.replace(/ADD TO CART/g, 'Out of Stock'))).toBe(false);
  });
  it('no cart and no stock text is dropped, never guessed', () => {
    expect(firstCryStock(tile1.replace(/ADD TO CART/g, 'View'))).toBeNull();
  });
});

describe('page parse', () => {
  it('keeps the explicit tile and drops the uncertain one', () => {
    const r = parseFirstCryPage(fixture);
    expect(r.valid.map((l) => l.pid)).toEqual(['100001']);
    expect(r.dropped.map((d) => d.pid)).toEqual(['100002']);
  });
});
