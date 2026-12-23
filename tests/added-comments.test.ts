// Comments in the files that are new to this branch carry no decision, order, amendment or item numbers, and no
// approval wording. Files that already existed on main keep their own comments unchanged.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const NEW_FILES = [
  'docs/data-fix-rollbacks/1157-john-deere-duplicate-review-rollback.sql',
  'docs/data-fix-rollbacks/1162-duplicate-review-pairs-rollback.sql',
  'src/app/ig/page.tsx',
  'src/app/upcoming-sets/page.tsx',
  'src/lib/ig-bio.ts',
  'src/lib/set-launches.ts',
  'src/lib/upcoming-sets-copy.ts',
  'src/lib/upcoming-sets.ts',
  'supabase/data-fixes/1157-john-deere-duplicate-review.sql',
  'supabase/data-fixes/1162-duplicate-review-pairs.sql',
  'supabase/migrations/20261222120000_set_launches.sql',
  'supabase/rollbacks/20261222120000_set_launches.rollback.sql',
  'tests/ig-bio-posts.test.ts',
  'tests/ig-bio.test.ts',
  'tests/review-pair-forwards.test.ts',
  'tests/set-launches.test.ts',
  'tests/upcoming-sets.test.ts',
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

describe('comments in files new to this branch carry no decision, order, amendment or item numbers', () => {
  for (const f of NEW_FILES) {
    it(f, () => {
      const lines = readFileSync(join(root, f), 'utf8').split('\n');
      const bad = lines
        .map((l, i) => ({ l, n: i + 1 }))
        .filter(({ l }) => COMMENT.test(l) && BAD.some((re) => re.test(l)));
      expect(bad.map((b) => `${f}:${b.n}`)).toEqual([]);
    });
  }
});
