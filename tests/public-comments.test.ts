// Comments in the files changed for the upcoming sets page, the review pair forwards and their data fixes carry no
// decision, order, amendment or item numbers, and no approval wording. Public text only says what the code does.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const FILES = [
  'next.config.mjs',
  'src/lib/kv-list-cache.ts',
  'src/lib/route-cadence.ts',
  'src/lib/set-launches.ts',
  'src/lib/upcoming-sets.ts',
  'src/lib/upcoming-sets-copy.ts',
  'src/app/upcoming-sets/page.tsx',
  'src/app/sitemap.ts',
  'worker/edge-cache.ts',
  'supabase/data-fixes/1157-john-deere-duplicate-review.sql',
  'supabase/data-fixes/1162-duplicate-review-pairs.sql',
  'docs/data-fix-rollbacks/1157-john-deere-duplicate-review-rollback.sql',
  'docs/data-fix-rollbacks/1162-duplicate-review-pairs-rollback.sql',
  'tests/set-launches.test.ts',
  'tests/upcoming-sets.test.ts',
  'tests/review-pair-forwards.test.ts',
  'tests/price-age-bound-pages.test.ts',
  'tests/unpriced-switch-equals-live.test.ts',
  'tests/corrections-copy.test.ts',
  'tests/theme-best-price.test.ts',
  'tests/public-comments.test.ts',
];
// A comment line: a // line, a /* or * block line, or a SQL -- line.
const COMMENT = /^\s*(\/\/|\/\*|\*|--)/;
const BAD = [
  /D-\d{4}-\d{2}-\d{2}-\d{2}/,
  /\bowner[- ]approved\b/i,
  /\border \d{3,4}\b/i,
  /\bamendment \d+\b/i,
  /\bitem \d+[a-z]?\b/i,
  /\bdecision \d+\b/i,
];

describe('comments carry no decision, order, amendment or item numbers', () => {
  for (const f of FILES) {
    it(f, () => {
      const lines = readFileSync(join(root, f), 'utf8').split('\n');
      const bad = lines
        .map((l, i) => ({ l, n: i + 1 }))
        .filter(({ l }) => COMMENT.test(l) && BAD.some((re) => re.test(l)));
      expect(bad.map((b) => `${f}:${b.n}`)).toEqual([]);
    });
  }
});
