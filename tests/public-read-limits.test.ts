// every read of the large tables in public code either has a limit, a range, a single-row
// read, a count only, or is named here as an exception with its reason and the table's present row count (production, 24 Dec 2026).
// A request returns at most 1,000 rows, so a read that is not bounded silently drops rows.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(__dirname, '..');
const TABLES = ['sets', 'store_prices', 'set_price_summary', 'price_history', 'news_articles', 'reviews', 'cmf_figures'];
const ROWS: Record<string, number> = { sets: 26670, store_prices: 2016, set_price_summary: 1134, price_history: 9380, news_articles: 675, reviews: 250, cmf_figures: 427 };
const SKIP = /[\\/](admin|api|account|auth|actions)[\\/]|[\\/](admin|api|account|auth|actions)\.|[\\/]scripts[\\/]|\.test\./;
const MARK = /\.limit\(|\.range\(|\.single\(|\.maybeSingle\(|head:\s*true|count:\s*'exact',\s*head/;

// file|table -> how many unmarked reads it has, why each is bounded, and the table's present row count.
const EXCEPTIONS: Record<string, { count: number; why: string; rows: number }> = {
  'src/app/deals/page.tsx|sets': { count: 1, why: 'in a loop of 150 set numbers', rows: ROWS.sets },
  'src/lib/set-answers-copy.ts|sets': { count: 1, why: 'in a loop of 150 set numbers (sets with an in-stock price today only)', rows: ROWS.sets },
  'src/app/lab/budget-calculator/page.tsx|sets': { count: 1, why: 'in a loop of 150 set numbers (sets with an in-stock price only)', rows: ROWS.sets },
  'src/app/lab/cmf-tracker/page.tsx|cmf_figures': { count: 1, why: 'the whole figure list in one read, shared for 24 hours; under 1,000 rows', rows: ROWS.cmf_figures },
  'src/app/minifig-hq/page.tsx|cmf_figures': { count: 1, why: 'the whole figure list in one read; under 1,000 rows', rows: ROWS.cmf_figures },
  'src/app/lab/price-drops/page.tsx|sets': { count: 1, why: 'in a loop of 150 set numbers', rows: ROWS.sets },
  'src/app/lab/retiring-soon/page.tsx|sets': { count: 1, why: 'the whole retiring list in one read; under 1,000 rows', rows: 340 },
  'src/app/sets/page.tsx|sets': { count: 2, why: 'one page of 48 set numbers (ids), and one range of 48 rows', rows: ROWS.sets },
  'src/app/sets/[slug]/page.tsx|sets': { count: 2, why: 'at most 4 candidate numbers from one address', rows: ROWS.sets },
  'src/lib/brickmas-bash.ts|sets': { count: 1, why: 'in a loop of 150 set numbers', rows: ROWS.sets },
  'src/lib/gate14-facts.ts|sets': { count: 1, why: 'a write (update), not a read', rows: ROWS.sets },
  'src/lib/generate-body.ts|store_prices': { count: 1, why: 'one set\'s offers (one row per store)', rows: ROWS.store_prices },
  'src/lib/writer-guard.ts|news_articles': { count: 1, why: 'the set numbers of the news of the last 30 days, read by the writer jobs only (no public page), one column', rows: ROWS.news_articles },
  'src/lib/writer-guard.ts|sets': { count: 1, why: 'the draft\'s own set by number (one row), and the names of the sets in the last 30 days of news (a short list of numbers); writer jobs only', rows: ROWS.sets },
  'src/lib/link-set-mentions.ts|sets': { count: 2, why: 'the set numbers named in one article', rows: ROWS.sets },
  'src/lib/lint.ts|sets': { count: 1, why: 'the set numbers named in one draft', rows: ROWS.sets },
  'src/lib/same-set-guard.ts|sets': { count: 1, why: 'the candidate numbers of one draft', rows: ROWS.sets },
  'src/lib/set-identity-read.ts|sets': { count: 1, why: 'the set numbers named in one draft', rows: ROWS.sets },
  'src/lib/theme-index.ts|sets': { count: 1, why: 'paged by range in the same function (the scan window is shorter than the chain)', rows: ROWS.sets },
  'src/lib/theme-page-data.ts|sets': { count: 1, why: 'one theme page of set numbers (at most 48)', rows: ROWS.sets },
  'src/lib/upcoming-sets-copy.ts|sets': { count: 1, why: 'the numbers of the upcoming list (a few)', rows: ROWS.sets },
  'src/lib/upcoming-sets-copy.ts|set_price_summary': { count: 1, why: 'the same few upcoming numbers', rows: ROWS.set_price_summary },
};

function walk(d: string, out: string[]): string[] {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

function scan() {
  const files = walk(join(root, 'src'), []).filter((f) => !SKIP.test(f));
  const re = new RegExp(`\\.from\\('(${TABLES.join('|')})'\\)`, 'g');
  const unmarked: Record<string, number> = {};
  let total = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const rel = relative(root, f).replace(/\\/g, '/');
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(src))) {
      total += 1;
      const semi = src.indexOf(';', m.index);
      const stmt = src.slice(m.index, Math.min(semi < 0 ? src.length : semi, m.index + 700));
      if (!MARK.test(stmt)) {
        const key = `${rel}|${m[1]}`;
        unmarked[key] = (unmarked[key] ?? 0) + 1;
      }
    }
  }
  return { total, unmarked };
}

describe('public reads of the large tables have a limit, or a named reason', () => {
  const { total, unmarked } = scan();

  it('scans the public code for the large tables', () => {
    expect(total).toBeGreaterThan(50);
  });

  it('every unmarked read is an exception with a reason and a present row count', () => {
    for (const [key, n] of Object.entries(unmarked)) {
      const ex = EXCEPTIONS[key];
      expect(ex, `unbounded read not named: ${key} (${n})`).toBeDefined();
      expect(n, `count changed: ${key}`).toBe(ex.count);
      expect(ex.why.length).toBeGreaterThan(10);
      expect(ex.rows).toBeGreaterThan(0);
    }
  });

  it('no exception is stale (every listed exception still exists)', () => {
    for (const key of Object.keys(EXCEPTIONS)) {
      expect(unmarked[key], `stale exception: ${key}`).toBe(EXCEPTIONS[key].count);
    }
  });

  it('a request is never asked for more than 1,000 rows without a range', () => {
    // A planted unbounded read is caught by the same rule.
    const planted = "supabase.from('sets').select('set_number')";
    const stmt = planted.slice(0, 700);
    expect(MARK.test(stmt)).toBe(false);
  });
});
