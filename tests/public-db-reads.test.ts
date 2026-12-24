// A9 (24 Dec 2026): a public page may read the database only through the shared copy store.
//
// The check follows imports from every public page and route (admin, api, account, auth and actions are not public). A file
// reached that calls the database must be on PENDING: the files still to move onto the copy store in the next part of the
// work. The list only shrinks: a new call in a file not on it fails the test, and so does a file on it that no longer calls
// the database (so the list is kept true). A planted call is shown to be caught.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, normalize } from 'node:path';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

const DB_CALL = /createServerClient\(|createPublicClient\(|supabaseRead|\.rpc\(|\.from\(\s*['"`]/;
const PRIVATE = /\/(admin|api|account|auth|actions)\//;

/** Files reached from public pages that call the database and are still to move onto the copy store (A4 and A5). */
export const PENDING: string[] = [
  'src/app/author/[slug]/page.tsx',
  'src/app/blog/[slug]/page.tsx',
  'src/app/blog/page.tsx',
  'src/app/brickmas-bash/page.tsx',
  'src/app/community/[slug]/page.tsx',
  'src/app/community/page.tsx',
  'src/app/compare/page.tsx',
  'src/app/deals/page.tsx',
  'src/app/guides/[slug]/page.tsx',
  'src/app/guides/page.tsx',
  'src/app/lab/budget-calculator/page.tsx',
  'src/app/lab/cmf-tracker/page.tsx',
  'src/app/lab/deals/page.tsx',
  'src/app/lab/price-drops/page.tsx',
  'src/app/lab/retiring-soon/page.tsx',
  'src/app/minifig-hq/page.tsx',
  'src/app/news/[slug]/page.tsx',
  'src/app/news/page.tsx',
  'src/app/opinion/[slug]/page.tsx',
  'src/app/opinion/page.tsx',
  'src/app/page.tsx',
  'src/app/reviews/[slug]/page.tsx',
  'src/app/reviews/page.tsx',
  'src/app/sets/page.tsx',
  'src/lib/brickmas-bash.ts',
  'src/lib/cmf-figures.ts',
  'src/lib/corrections-copy.ts',
  'src/lib/home-copy.ts',
  'src/lib/price-summary.ts',
  'src/lib/set-identity.ts',
  'src/lib/sets-order.ts',
  'src/lib/short-links-db.ts',
  'src/lib/theme-page-data.ts',
  'src/lib/wishlist-sets.ts',
];

/** Files that call the database inside a copy-store callback (storedCache, cachedList, cachedValue), or are the client builder. */
export const INSIDE_COPY_STORE: string[] = [
  'src/app/sets/[slug]/page.tsx',
  'src/lib/shared-copy.ts',
  'src/lib/no-storage-render.ts',
  'src/lib/price-summary-copy.ts',
  'src/lib/store-price-copy.ts',
  'src/lib/stores.ts',
  'src/lib/store-filter.ts',
  'src/lib/supabase.ts',
  'src/lib/theme-index.ts',
  'src/lib/upcoming-sets-copy.ts',
  'src/lib/home-copy.ts',
  'src/lib/corrections-copy.ts',
];

/** Writes stay on the database (A6): a sign-up is a write, not a public read. */
export const WRITES: string[] = ['src/app/actions/newsletter.ts'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(ROOT, p).split('\\').join('/');

const IMPORT = /(?:import|export)[^;'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g;

/** Resolves an import of a src file to a src file path (relative to the repo), or null. */
export function resolveImport(spec: string, fromFile: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('.')) base = normalize(join(dirname(join(ROOT, fromFile)), spec));
  else return null;
  for (const c of [base + '.ts', base + '.tsx', join(base, 'index.ts'), join(base, 'index.tsx'), base]) {
    if (existsSync(c) && statSync(c).isFile()) return rel(c);
  }
  return null;
}

/** Files reachable from a list of entry files, following src imports. */
export function reachableFrom(entries: string[], read: (f: string) => string): string[] {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f) || !f.startsWith('src/')) continue;
    seen.add(f);
    let text: string;
    try { text = read(f); } catch { continue; }
    for (const m of text.matchAll(IMPORT)) {
      const r = resolveImport(m[1] ?? m[2], f);
      if (r) stack.push(r);
    }
  }
  return [...seen];
}

/**
 * The violations: reachable files that call the database and are neither pending nor inside the copy store, and pending
 * files that no longer call the database (the list must be kept true).
 */
export function checkDirectReads(reachable: string[], read: (f: string) => string, pending: string[], inside: string[]): string[] {
  const problems: string[] = [];
  const calls = new Set(reachable.filter((f) => DB_CALL.test(read(f))));
  for (const f of calls) {
    if (!pending.includes(f) && !inside.includes(f) && !WRITES.includes(f)) problems.push(`${f}: reads the database outside the copy store`);
  }
  for (const f of pending) {
    if (!calls.has(f)) problems.push(`${f}: on PENDING but no longer reads the database; remove it from the list`);
  }
  return problems;
}

function publicEntries(): string[] {
  return walk(join(SRC, 'app'))
    .map(rel)
    .filter((f) => /\/(page|route)\.tsx?$/.test(f) && !PRIVATE.test(f.replace(/^src\/app/, '/')));
}

describe('a public page reads the database only through the copy store', () => {
  it('the real public pages reach no database read outside the copy store and the pending list', () => {
    const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
    const reachable = reachableFrom(publicEntries(), read);
    expect(checkDirectReads(reachable, read, PENDING, INSIDE_COPY_STORE)).toEqual([]);
  });

  it('a planted direct call in a public page is caught', () => {
    const planted: Record<string, string> = {
      'src/app/planted/page.tsx': "import { createServerClient } from '@/lib/supabase';\nexport default async function P() { const s = createServerClient(); await s.from('news_articles').select('*'); return null; }",
      'src/lib/supabase.ts': 'export function createServerClient() { return {} as any; }',
    };
    const read = (f: string) => {
      if (f in planted) return planted[f];
      return '';
    };
    const reachable = reachableFrom(['src/app/planted/page.tsx'], read);
    const problems = checkDirectReads(reachable, read, [], []);
    expect(problems).toContain('src/app/planted/page.tsx: reads the database outside the copy store');
  });

  it('a file on the pending list that no longer reads the database is reported', () => {
    const read = () => 'export const x = 1;';
    expect(checkDirectReads(['src/lib/brickmas-bash.ts'], read, ['src/lib/brickmas-bash.ts'], [])).toEqual([
      'src/lib/brickmas-bash.ts: on PENDING but no longer reads the database; remove it from the list',
    ]);
  });
});
