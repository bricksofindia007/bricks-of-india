// Wishlist and My Collection without sign-in (order 38, part C). Source checks; the browser behaviour is proved separately.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('C1: the price route reads with the shared reader, not a missing key', () => {
  const route = read('src/app/api/saved-sets/route.ts');
  it('has no key of its own and never names the missing key', () => {
    expect(route).not.toMatch(/SUPABASE_PRICE_READER_KEY/);
    expect(route).not.toMatch(/getSecret\(/);
  });
  it('prices come from the shared price list, fresh prices only', () => {
    expect(route).toMatch(/getPriceSummaries\(null, ids\)/);
    expect(route).toMatch(/isPriceFresh\(s\.best_scraped_at\)/);
  });
  it('catalogue facts come from one row per set, kept 24 hours', () => {
    expect(read('src/lib/collection-facts.ts')).toMatch(/ARTICLE_COPY_SECONDS/);
  });
  it('a set number that is not in the catalogue is not kept', () => {
    expect(read('src/lib/collection-facts.ts')).toMatch(/return data \? normalise\(data\)|if \(!r\) return null/);
  });
  it('at most the existing cap per call', () => {
    expect(route).toMatch(/ids\.length > PRICE_READ_CAP/);
  });
});

describe('C2: My Collection is on in both flag files, Minifigures stays off', () => {
  it('TypeScript flags', () => {
    expect(read('src/lib/feature-flags.ts')).toMatch(/^\s*myCollectionPage: true,/m);
    expect(read('src/lib/feature-flags.ts')).toMatch(/^\s*myCollectionFigures: false,/m);
  });
  it('Python flags', () => {
    expect(read('config/feature_flags.py')).toMatch(/"my_collection_page": True/);
  });
});

describe('C4 and C5: the wishlist card moves a set in one step; the empty states link on', () => {
  const page = read('src/app/my/MyCollection.tsx');
  it('"I own this now" moves the set: the collection write, then the wishlist removal, and not when the shelf is full', () => {
    expect(page).toMatch(/I own this now/);
    expect(page).toMatch(/const ownWishSet = /);
    expect(page).toMatch(/setOwnNote\(VOICE\.limitReached\)/);
    expect(page).toMatch(/removeFromWish\(w\.set\);/);
  });
  it('an empty wishlist links to Deals and Sets', () => {
    expect(page).toMatch(/href="\/deals"[\s\S]*href="\/sets"|href="\/sets"[\s\S]*href="\/deals"/);
  });
  it('an empty collection shows the approved line and a search box that goes to the compare page', () => {
    expect(page).toMatch(/\{VOICE\.collectionEmpty\}/);
    expect(page).toMatch(/<form action="\/compare" method="get"/);
    expect(page).toMatch(/name="q"/);
  });
});

describe('C6: the Brick Portfolio tile leads to My Collection and is no longer soon', () => {
  it('href is /my and status is live', () => {
    const tools = read('src/lib/lab-tools.ts');
    const block = tools.slice(tools.indexOf('"The Brick Portfolio"') - 60, tools.indexOf('"The Brick Portfolio"') + 200);
    expect(block).toMatch(/href: "\/my"/);
    expect(block).toMatch(/status: "live"/);
    expect(block).not.toMatch(/coming_soon/);
  });
});

describe('the shared wishlist page keeps no My Collection link (order 38, C3 fix)', () => {
  it('a shared list does not offer the visitor their own collection', () => {
    expect(read('src/app/wishlist/[sets]/page.tsx')).not.toMatch(/My Collection/);
  });
});
