import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// One Deals page (25 Dec 2026): /deals is the only deals page, the Lab address leads to it for good.
const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('one Deals page', () => {
  it('the Lab deals address redirects permanently to /deals, with no chain', () => {
    const config = read('next.config.mjs');
    expect(config).toMatch(/source: '\/lab\/deals', destination: '\/deals', permanent: true/);
  });

  it('the Lab deals page file is gone', () => {
    expect(fs.existsSync(path.join(root, 'src/app/lab/deals/page.tsx'))).toBe(false);
  });

  it('India Deals Today is no longer a Lab tool', () => {
    expect(read('src/lib/lab-tools.ts')).not.toMatch(/india-deals|India Deals Today/);
  });

  it('every card on /deals has a direct Buy link to the store listing', () => {
    const list = read('src/components/deals/DealsList.tsx');
    expect(list).toMatch(/Buy on \{r\.prim\}/);
    expect(list).toMatch(/click_store_listing/);
    expect(list).toMatch(/min-h-\[44px\]/);
  });

  it('the Toycra code is shown only in the Toycra banner, not repeated on the page', () => {
    // Source comments may name the code; only what the visitor sees is checked.
    expect(read('src/app/deals/page.tsx').replace(/\/\/.*$/gm, '')).not.toMatch(/ABHINAV12/);
  });

  it('the deals picture is a BOI mascot, not the picture with another tool\'s mark', () => {
    const page = read('src/app/deals/page.tsx');
    expect(page).toMatch(/MASCOTS\.blue\.celebrate/);
    expect(page).not.toMatch(/MASCOTS\.both\.celebrate/);
  });
});
