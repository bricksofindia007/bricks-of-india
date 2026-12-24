// A6 (24 Dec 2026): accounts, admin, sign-in, limits and every write read and write the database directly, and never touch the
// copy store. A private read cannot be stored.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

const COPY_STORE = /storedCache|sharedCopy|sharedCopyWith|cachedList|cachedValue|readStorePriceRows|readSummaryRows|readSetPrices|memoryWindow|unstable_cache\(/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(ROOT, p).split('\\').join('/');

/** The private surface: account, admin, sign-in, API routes, server actions, and their libraries. */
export const PRIVATE_FILES = [
  ...walk(join(SRC, 'app/admin')),
  ...walk(join(SRC, 'app/api')),
  ...walk(join(SRC, 'app/account')),
  ...walk(join(SRC, 'app/auth')),
  ...walk(join(SRC, 'app/actions')),
  ...walk(join(SRC, 'app/my')),
  join(SRC, 'lib/admin-session.ts'),
  join(SRC, 'lib/login-limit.ts'),
  join(SRC, 'lib/signin-store.ts'),
  join(SRC, 'lib/publish-draft.ts'),
].filter((p) => statSync(p).isFile()).map(rel);

describe('private reads never go through the copy store', () => {
  it('the private surface is found (the test is not vacuous)', () => {
    expect(PRIVATE_FILES.length).toBeGreaterThan(10);
    expect(PRIVATE_FILES.some((f) => f.startsWith('src/app/admin/'))).toBe(true);
  });

  it('no private file uses a copy-store function', () => {
    const hits = PRIVATE_FILES.filter((f) => COPY_STORE.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(hits).toEqual([]);
  });

  it('no private file imports the copy-store modules', () => {
    const modules = /from\s+['"]@\/lib\/(shared-copy|no-storage-render|kv-list-cache|store-price-copy|price-summary-copy|home-copy|upcoming-sets-copy|corrections-copy|theme-index)['"]/;
    const hits = PRIVATE_FILES.filter((f) => modules.test(readFileSync(join(ROOT, f), 'utf8')));
    expect(hits).toEqual([]);
  });

  it('a private read is not stored: the copy store refuses any read it is not given', async () => {
    const { sharedCopyWith } = await import('@/lib/shared-copy');
    let loads = 0;
    const load = async () => ({ value: ++loads, storable: false });
    // A private read is never passed through the store; the store itself keeps nothing that is not storable.
    expect(await sharedCopyWith(null, 'private', 3600, load, 0)).toBe(1);
    expect(await sharedCopyWith(null, 'private', 3600, load, 1000)).toBe(2);
    expect(loads).toBe(2);
  });
});
