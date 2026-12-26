// Negative tests for the reviews page move (price functions, public key only) and the public text rule.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');

// Code only: comments may mention the old client name without using it.
function codeOnly(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('reviews page: server-side price reads (service role, server only)', () => {
  const page = readFileSync(join(root, 'src/app/reviews/[slug]/page.tsx'), 'utf8');
  // The price reads moved to their own module (a page file may export only page fields).
  const prices = readFileSync(join(root, 'src/lib/review-prices.ts'), 'utf8');

  it('does not name the service key in the page (the client helper reads it)', () => {
    expect(page).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it('reads the store prices from the shared price list, and the stock history through the price function', () => {
    expect(prices).toMatch(/readPriceIndex\(/);
    expect(prices).toMatch(/rpc\('get_price_history'/);
    expect(prices).not.toMatch(/\.from\('store_prices'\)/);
    expect(prices).not.toMatch(/\.from\('price_history'\)/);
  });

  it('takes the deal tier and the MRP the set page uses from the summary (no price source, no store list)', () => {
    expect(prices).toMatch(/deal_tier/);
    expect(prices).not.toMatch(/getPriceSummaries\(/);
    expect(prices).not.toMatch(/anchor_source|best_store_ids/);
  });
});

describe('price summary helpers: the summary list is read from the database once, in the shared list', () => {
  it('the summary list reads the summary view (other pages render more fields)', () => {
    const list = codeOnly(readFileSync(join(root, 'src/lib/price-summary-copy.ts'), 'utf8'));
    expect(list).toMatch(/from\('set_price_summary'\)/);
  });
  it('the price summary helper reads the shared list, not the view', () => {
    const helper = codeOnly(readFileSync(join(root, 'src/lib/price-summary.ts'), 'utf8'));
    const shared = helper.slice(helper.indexOf('export async function getPriceSummaries'), helper.indexOf('/** The one summary field'));
    expect(shared).toMatch(/readPriceIndex\(/);
    expect(shared).not.toMatch(/from\('set_price_summary'\)/);
  });
});

describe('public text: no price rule in llms.txt', () => {
  const llms = readFileSync(join(root, 'public/llms.txt'), 'utf8');

  it('states no MRP rule', () => {
    expect(llms).not.toMatch(/MRP/);
  });
});
