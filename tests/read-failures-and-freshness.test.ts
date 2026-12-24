// 24 Dec 2026, items 1 to 5 of the traffic fix: a failed read is never an answer, a real not-found lives 5 minutes in memory,
// the change list reads every row, a copy is capped at 24 hours on read when the list is unknown, and review and guide copies
// are checked against the list for their own address.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');

vi.mock('@/lib/price-freshness', async (importOriginal) => ({ ...(await importOriginal<object>()), NO_STORAGE_BUILD: true }));

import { memoryWindow, clearMemoryWindow, NOT_FOUND_MEMORY_SECONDS } from '../src/lib/no-storage-render';
import { must, mustOne } from '../src/lib/read-result';
import { sharedCopyStampedWith, copyKeyFor, type CopyKv } from '../src/lib/shared-copy';
import { changesFrom, copyChecksFor, CHANGE_UNKNOWN_LIFE_CAP_SECONDS, changeKey, loadChangeRows, type ChangeList } from '../src/lib/change-list';

const LOADER_FILES = [
  'src/app/news/[slug]/page.tsx', 'src/app/reviews/[slug]/page.tsx', 'src/app/guides/[slug]/page.tsx', 'src/app/blog/[slug]/page.tsx',
  'src/app/blog/page.tsx', 'src/app/opinion/[slug]/page.tsx', 'src/app/opinion/page.tsx', 'src/app/author/[slug]/page.tsx',
  'src/app/community/[slug]/page.tsx', 'src/app/lab/budget-calculator/page.tsx', 'src/app/lab/retiring-soon/page.tsx',
  'src/app/deals/page.tsx', 'src/app/lab/deals/page.tsx', 'src/app/minifig-hq/page.tsx', 'src/app/lab/cmf-tracker/page.tsx',
  'src/app/brickmas-bash/page.tsx', 'src/app/sets/page.tsx', 'src/app/sets/[slug]/page.tsx', 'src/app/guides/page.tsx',
  'src/lib/theme-page-data.ts', 'src/lib/wishlist-sets.ts', 'src/lib/change-list.ts', 'src/lib/theme-index.ts', 'src/lib/compare-sets.ts', 'src/lib/review-prices.ts',
];

const DAY = 24 * 3600 * 1000;

// A key-value stand-in that keeps what it is given.
function fakeKv(): CopyKv & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async (key: string) => (store.has(key) ? JSON.parse(store.get(key)!) : null),
    put: async (key: string, value: string) => { store.set(key, value); },
    delete: async (key: string) => { store.delete(key); },
  } as unknown as CopyKv & { store: Map<string, string> };
}

describe('a failed read is never an answer (item 1)', () => {
  it('must() throws on an error and returns the rows otherwise', () => {
    expect(() => must({ data: null, error: { message: 'down' } })).toThrow('down');
    expect(must({ data: [{ a: 1 }], error: null })).toEqual([{ a: 1 }]);
  });
  it('mustOne() treats only "no such row" (PGRST116) as not found; any other error throws', () => {
    expect(mustOne({ data: null, error: { message: 'no rows', code: 'PGRST116' } })).toBeNull();
    expect(() => mustOne({ data: null, error: { message: 'timeout', code: '57014' } })).toThrow('timeout');
    expect(mustOne({ data: { slug: 'x' }, error: null })).toEqual({ slug: 'x' });
  });

  // Table: every cached loader and every direct read in a page that feeds one. A direct awaited read must be wrapped by a
  // checked helper, or the next lines must look at its error.

  const WRAPPED = /\b(must|mustOne|readAllRows|fetchAllRows|checked)\(|Promise\.all/;
  for (const f of LOADER_FILES) {
    it(`${f}: every direct read is checked for its error`, () => {
      const lines = readFileSync(join(ROOT, f), 'utf8').split('\n');
      const bad: string[] = [];
      lines.forEach((line, i) => {
        if (!/await\s+(supabase|sb|createServerClient\(|supabaseRead|client)\b/.test(line)) return;
        if (WRAPPED.test(line)) return;
        const near = lines.slice(i, i + 6).join('\n');
        if (!/\berror\b/.test(near)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
      expect(bad).toEqual([]);
    });
  }

  it('a failing read stores nothing in memory: the next read runs again', async () => {
    let calls = 0;
    const failing = memoryWindow(async () => { calls += 1; if (calls === 1) throw new Error('down'); return { ok: true }; }, ['t1'], 3600, () => 0);
    await expect(failing()).rejects.toThrow('down');
    expect(await failing()).toEqual({ ok: true });
    expect(calls).toBe(2);
  });
  it('a failing read stores nothing in the shared copy: the next read tries again', async () => {
    const kv = fakeKv();
    let calls = 0;
    const load = async () => { calls += 1; if (calls === 1) throw new Error('down'); return { value: { n: calls }, storable: true }; };
    await expect(sharedCopyStampedWith(kv, 'x', 3600, load, Date.now())).rejects.toThrow('down');
    expect(kv.store.size).toBe(0);
    expect((await sharedCopyStampedWith(kv, 'x', 3600, load, Date.now())).value).toEqual({ n: 2 });
  });
});

describe('a real not-found is kept in memory for at most 5 minutes (item 2)', () => {
  beforeEach(() => clearMemoryWindow());
  it('null stays 5 minutes, then the read runs again', async () => {
    let t = 1_000_000;
    let calls = 0;
    const read = memoryWindow(async () => { calls += 1; return null; }, ['nf'], 3600, () => t, (v) => v === null);
    await read();
    t += (NOT_FOUND_MEMORY_SECONDS - 10) * 1000;
    await read();
    expect(calls).toBe(1);
    t += 20 * 1000;
    await read();
    expect(calls).toBe(2);
  });
  it('a found value keeps its full window', async () => {
    let t = 1_000_000;
    let calls = 0;
    const read = memoryWindow(async () => { calls += 1; return { x: 1 }; }, ['found'], 3600, () => t, (v) => v === null);
    await read();
    t += 10 * 60 * 1000;
    await read();
    expect(calls).toBe(1);
  });
});

describe('the change list reads every row (item 3)', () => {
  it('2,300 changed sets are all read and all counted', async () => {
    const now = Date.parse('2026-12-24T10:00:00.000Z');
    const rows = Array.from({ length: 2300 }, (_, i) => ({ set_number: String(10000 + i), updated_at: new Date(now - 60_000).toISOString(), id: `id-${i}` }));
    const builder = (table: string) => {
      let filtered: unknown[] = table === 'sets' ? rows : [];
      const q: Record<string, unknown> = {
        select: () => q, gte: () => q, or: () => q, order: () => q, in: () => q,
        range: async (from: number, to: number) => ({ data: filtered.slice(from, to + 1), error: null }),
      };
      return q;
    };
    vi.resetModules();
    vi.doMock('../src/lib/supabase', () => ({ createServerClient: () => ({ from: builder }) }));
    const mod = await import('../src/lib/change-list');
    const got = await mod.loadChangeRows(now);
    expect(got.sets).toHaveLength(2300);
    const list = changesFrom(got, now);
    expect(Object.keys(list.changes).filter((k) => k.startsWith('set:'))).toHaveLength(2300);
    vi.doUnmock('../src/lib/supabase');
  });
});

describe('a copy is capped at 24 hours on read when the list is unknown (item 4)', () => {
  it('a three-day copy is not used when the list cannot be read', async () => {
    const kv = fakeKv();
    const now = Date.now();
    kv.store.set(copyKeyFor('n'), JSON.stringify({ at: now - 3 * DAY, life: 7 * 24 * 3600, value: 'old' }));
    let loads = 0;
    const opts = copyChecksFor(null, 'review:x');
    const got = await sharedCopyStampedWith(kv, 'n', 7 * 24 * 3600, async () => { loads += 1; return { value: 'new', storable: true }; }, now, opts);
    expect(got.value).toBe('new');
    expect(loads).toBe(1);
    expect(opts.lifeCap).toBe(CHANGE_UNKNOWN_LIFE_CAP_SECONDS);
  });
  it('a copy younger than 24 hours is still used when the list is unknown', async () => {
    const kv = fakeKv();
    const now = Date.now();
    kv.store.set(copyKeyFor('m'), JSON.stringify({ at: now - 3600 * 1000, life: 7 * 24 * 3600, value: 'kept' }));
    const got = await sharedCopyStampedWith(kv, 'm', 7 * 24 * 3600, async () => ({ value: 'new', storable: true }), now, copyChecksFor(null, 'review:x'));
    expect(got.value).toBe('kept');
  });
});

describe('review and guide copies check the list for their own address (item 5)', () => {
  it('an edited review is not served from its older copy; an untouched one is', async () => {
    const kv = fakeKv();
    const t0 = Date.parse('2026-12-24T09:00:00.000Z');
    const list: ChangeList = { changes: { [changeKey.review('edited')]: t0 + 30 * 60 * 1000 } };
    kv.store.set(copyKeyFor('r1'), JSON.stringify({ at: t0, life: 86400, value: 'before edit' }));
    kv.store.set(copyKeyFor('r2'), JSON.stringify({ at: t0, life: 86400, value: 'untouched' }));
    const edited = await sharedCopyStampedWith(kv, 'r1', 86400, async () => ({ value: 'after edit', storable: true }), t0 + 60 * 60 * 1000, copyChecksFor(list, changeKey.review('edited')));
    const untouched = await sharedCopyStampedWith(kv, 'r2', 86400, async () => ({ value: 'reloaded', storable: true }), t0 + 60 * 60 * 1000, copyChecksFor(list, changeKey.review('untouched')));
    expect(edited.value).toBe('after edit');
    expect(untouched.value).toBe('untouched');
  });
  it('a guide edited after its copy is read again', async () => {
    const kv = fakeKv();
    const t0 = Date.parse('2026-12-24T09:00:00.000Z');
    const list: ChangeList = { changes: { [changeKey.guide('g')]: t0 + 1000 } };
    kv.store.set(copyKeyFor('g1'), JSON.stringify({ at: t0, life: 86400, value: 'old guide' }));
    const got = await sharedCopyStampedWith(kv, 'g1', 86400, async () => ({ value: 'new guide', storable: true }), t0 + 5000, copyChecksFor(list, changeKey.guide('g')));
    expect(got.value).toBe('new guide');
  });
});

// Keep the file list honest: no page file was left out of the static table above.
describe('the static table covers the pages that hold cached reads', () => {
  it('every file with a cached read is in the table or is a list helper', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(n)) files.push(p); } };
    walk(join(ROOT, 'src/app')); walk(join(ROOT, 'src/lib'));
    const withCache = files.filter((f) => /storedCache\(|changeCheckedCache\(/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(ROOT.length + 1).replace(/\\/g, '/'));
    const table = new Set(['src/lib/collection-facts.ts', 'src/app/news/page.tsx', 'src/lib/theme-index.ts', 'src/lib/compare-sets.ts', 'src/lib/review-prices.ts', 'src/lib/set-answers-copy.ts', 'src/lib/no-storage-render.ts', 'src/lib/change-list.ts', 'src/app/api/cmf-figures/route.ts']);
    for (const f of withCache) if (!table.has(f) && !(LOADER_FILES.includes(f))) expect.fail(`not in the table: ${f}`);
  });
});
