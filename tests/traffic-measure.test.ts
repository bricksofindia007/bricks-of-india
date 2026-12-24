// a counting stand-in for the database and the key-value store. It behaves like the real
// database where it matters here: a request returns at most 1,000 rows, and count: 'exact' gives the full match count. The catalogue
// is 26,670 sets, 906 of them priced, spread over the whole list. Each address is opened twice; the second opening is a new Worker
// (module memory cleared, shared copies kept) and must make 0 database requests. The sets each page shows are counted from its
// rendered markup and checked against a count made from the test data. Results go to MEASURE_OUT when it is set.
import { describe, it, expect, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';

const N = 26670;
const PRICED = 906;
const WORDS = ['Castle', 'Space', 'Ninja', 'Friends', 'Star', 'Wars', 'City', 'Train', 'Dragon', 'Ocean', 'Garden', 'Technic', 'Speed', 'Brick', 'Mini', 'Hero'];
const THEME_NAMES = Array.from({ length: 150 }, (_, i) => `${WORDS[i % WORDS.length]} ${['Series', 'Collection', 'Line', 'World'][i % 4]} ${i}`);

const G = vi.hoisted(() => {
  const db: Record<string, any[]> = {};
  const counters = { requests: 0, bytes: 0, names: [] as string[] };
  const kv = new Map<string, string>();
  const kvStats = { reads: 0, writes: 0, deletes: 0, bytesWritten: 0 };
  const kvPuts: string[] = [];

  const count = (value: unknown, name: string) => {
    counters.requests += 1;
    counters.names.push(name);
    counters.bytes += JSON.stringify(value ?? null).length;
  };
  const CAP = 1000;

  const matches = (row: any, f: { op: string; col: string; v: any }) => {
    const x = row[f.col];
    switch (f.op) {
      case 'eq': return x === f.v;
      case 'neq': return x !== f.v;
      case 'in': return (f.v as unknown[]).includes(x);
      case 'gte': return x != null && x >= f.v;
      case 'lte': return x != null && x <= f.v;
      case 'gt': return x != null && x > f.v;
      case 'lt': return x != null && x < f.v;
      case 'is': return f.v === null ? x == null : x === f.v;
      case 'not_null': return x != null;
      case 'ilike': return String(x ?? '').toLowerCase().includes(String(f.v).replace(/%/g, '').toLowerCase());
      default: return true;
    }
  };

  function builder(table: string) {
    const st: any = { filters: [] as any[], order: null as null | { col: string; asc: boolean }, range: null as null | [number, number], single: false, maybe: false, limit: null as number | null, head: false, exact: false };
    const b: any = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => { if (opts?.count === 'exact') st.exact = true; if (opts?.head) st.head = true; return b; },
      eq: (col: string, v: any) => { st.filters.push({ op: 'eq', col, v }); return b; },
      neq: (col: string, v: any) => { st.filters.push({ op: 'neq', col, v }); return b; },
      in: (col: string, v: any[]) => { st.filters.push({ op: 'in', col, v }); return b; },
      gte: (col: string, v: any) => { st.filters.push({ op: 'gte', col, v }); return b; },
      lte: (col: string, v: any) => { st.filters.push({ op: 'lte', col, v }); return b; },
      gt: (col: string, v: any) => { st.filters.push({ op: 'gt', col, v }); return b; },
      lt: (col: string, v: any) => { st.filters.push({ op: 'lt', col, v }); return b; },
      is: (col: string, v: any) => { st.filters.push({ op: 'is', col, v }); return b; },
      ilike: (col: string, v: any) => { st.filters.push({ op: 'ilike', col, v }); return b; },
      not: (col: string, op: string, v: any) => { st.filters.push(op === 'is' && v === null ? { op: 'not_null', col } : { op: 'neq', col, v }); return b; },
      or: () => b,
      order: (col: string, opts?: { ascending?: boolean }) => { st.order = { col, asc: opts?.ascending !== false }; return b; },
      range: (from: number, to: number) => { st.range = [from, to]; return b; },
      limit: (n: number) => { st.limit = n; return b; },
      single: () => { st.single = true; return b; },
      maybeSingle: () => { st.maybe = true; return b; },
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
        try {
          let rows = (db[table] ?? []).filter((row) => st.filters.every((f: any) => matches(row, f)));
          const total = rows.length;
          if (st.order) {
            const { col, asc } = st.order;
            rows = [...rows].sort((a, c) => ((a[col] ?? 0) < (c[col] ?? 0) ? -1 : (a[col] ?? 0) > (c[col] ?? 0) ? 1 : 0) * (asc ? 1 : -1));
          }
          if (st.range) rows = rows.slice(st.range[0], st.range[1] + 1);
          if (st.limit != null) rows = rows.slice(0, st.limit);
          rows = rows.slice(0, CAP); // the real database returns at most 1,000 rows a request
          let out: { data: any; error: any; count?: number };
          if (st.single || st.maybe) {
            const one = rows[0] ?? null;
            out = one || st.maybe ? { data: one, error: null } : { data: null, error: { message: 'no rows', code: 'PGRST116' } };
          } else {
            out = { data: st.head ? null : rows, error: null, count: st.exact ? total : undefined };
          }
          count(out.data, table);
          resolve(out);
        } catch (e) { reject(e); }
      },
    };
    return b;
  }

  function rpc(fn: string, args: any) {
    const exec = () => {
      let data: any = null;
      if (fn === 'set_page_data') {
        const set = (db.sets ?? []).find((s) => s.set_number === args.p_set_number);
        if (set) {
          data = {
            set, related: [], coverage: { news: [], guides: [], reviews: [] },
            store_prices: (db.store_prices ?? []).filter((p) => p.set_id === set.set_number),
            summary: (db.set_price_summary ?? []).find((s) => s.set_id === set.set_number) ?? null,
            related_prices: [], related_summaries: [],
          };
        }
      } else if (fn === 'get_distinct_themes') {
        data = [...new Set((db.sets ?? []).map((s) => s.theme))].map((theme) => ({ theme }));
      } else if (fn === 'get_price_history') data = [];
      count(data, 'rpc:' + fn);
      return { data, error: null };
    };
    return { then: (resolve: (v: unknown) => void) => resolve(exec()) };
  }

  const client = { from: (table: string) => builder(table), rpc };
  const kvFake = {
    get: async (key: string) => { kvStats.reads += 1; const v = kv.get(key); return v === undefined ? null : JSON.parse(v); },
    put: async (key: string, value: string) => { kvStats.writes += 1; kvStats.bytesWritten += value.length; kvPuts.push(key.slice(0, 40)); kv.set(key, value); },
    delete: async (key: string) => { kvStats.deletes += 1; kv.delete(key); },
  };
  return { db, counters, kv, kvStats, kvPuts, client, kvFake };
});

vi.mock('@/lib/price-freshness', async (importOriginal) => ({ ...(await importOriginal<object>()), NO_STORAGE_BUILD: true }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, unstable_noStore: () => {} }));
vi.mock('@/lib/supabase', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createServerClient: () => G.client,
  createPublicClient: () => G.client,
  supabase: G.client,
  supabaseRead: G.client,
}));
vi.mock('@/lib/kv-list-cache', async (importOriginal) => ({ ...(await importOriginal<object>()), siteKv: async () => G.kvFake }));
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: async () => ({ env: { BOI_SNAPSHOTS: G.kvFake } }) }));
// Client components use the router hooks; the stand-in renders without a router.
vi.mock('next/navigation', async (importOriginal) => ({ ...(await importOriginal<object>()), usePathname: () => '/', useRouter: () => ({ push() {}, replace() {}, refresh() {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/rebrickable', () => ({ searchSets: async () => { throw new Error('offline in the stand-in'); } }));

import { canonicalSetSlug } from '../src/lib/set-identity';

/** The test data, built once: 26,670 sets, 906 priced (spread over the whole list), 340 retiring, 427 figures. */
const priceOf = (i: number) => 500 + ((i * 7919) % 19500); // mrp in rupees, deterministic
const pricedIdx = new Set(Array.from({ length: PRICED }, (_, k) => Math.floor((k * N) / PRICED)));
const retiringIdx = new Set(Array.from({ length: 340 }, (_, k) => Math.floor((k * N) / 340) + 1).filter((i) => i < N));

function seed() {
  const sets = Array.from({ length: N }, (_, i) => {
    const n = String(10000 + i);
    const year = 1958 + ((i * 37) % 69);
    return {
      id: `id-${n}`, set_number: n, name: `Set ${i} ${i % 2 ? 'Castle' : 'Space'}`, theme: THEME_NAMES[(i * 11) % THEME_NAMES.length],
      subtheme: null, year, pieces: 50 + ((i * 13) % 4000), image_url: `https://img.example/${n}.jpg`, age_range: null,
      lego_mrp_inr: priceOf(i), mrp_verified: true, minifigs: null, description: null,
      created_at: '2026-12-01', updated_at: '2026-12-20',
      is_retiring_soon: retiringIdx.has(i), retirement_date: retiringIdx.has(i) ? '2027-01-31' : null,
      rebrickable_id: `${n}-1`,
    };
  });
  const priced = sets.filter((_, i) => pricedIdx.has(i));
  G.db.sets = sets;
  G.db.store_prices = priced.flatMap((s) => [
    { id: `sp-${s.set_number}-a`, set_id: s.set_number, store_id: 'mybrickhouse', price_inr: Math.round(s.lego_mrp_inr * 0.9), compare_at_price_inr: null, in_stock: true, product_url: `https://example.com/${s.set_number}/a`, scraped_at: new Date(Date.now() - 3600_000).toISOString() },
    { id: `sp-${s.set_number}-b`, set_id: s.set_number, store_id: 'toycra', price_inr: Math.round(s.lego_mrp_inr * 0.85), compare_at_price_inr: null, in_stock: true, product_url: `https://example.com/${s.set_number}/b`, scraped_at: new Date(Date.now() - 3600_000).toISOString() },
  ]);
  G.db.set_price_summary = priced.map((s, k) => ({ set_id: s.set_number, anchor_mrp_inr: s.lego_mrp_inr, anchor_source: 'catalogue', best_price_inr: Math.round(s.lego_mrp_inr * 0.85), best_store_ids: ['toycra'], best_scraped_at: new Date(Date.now() - 3600_000).toISOString(), in_stock_store_count: 2, discount_pct: 15, deal_tier: k % 4 === 0 ? 'deal' : null }));
  G.db.stores = [{ id: 'mybrickhouse', display_enabled: true, display_order: 1, name: 'MyBrickHouse', site_url: 'https://mybrickhouse.example', affiliate_note: null, price_precision: 0 }, { id: 'toycra', display_enabled: true, display_order: 2, name: 'ToyCra', site_url: 'https://toycra.example', affiliate_note: null, price_precision: 0 }];
  G.db.cmf_figures = Array.from({ length: 427 }, (_, i) => ({ id: `cmf-${i}`, figure_number: `CMF-${i}`, series_set_number: String(10000 + ((i * 17) % N)), name: `Figure ${i}`, year: 2020 + (i % 6), image_url: null, series_name: 'Series', figure_index: i % 16 }));
  const news = [1, 2, 3].map((k) => ({ slug: `news-${k}`, title: `News ${k}`, excerpt: 'x', content: `Read more about [set](/sets/${sets[k].set_number}-x).`, published_at: '2026-12-20', set_number: sets[k].set_number, category: 'News', hero_image: null, author_slug: null, updated_at: '2026-12-20' }));
  const reviews = [1, 2, 3].map((k) => ({ slug: `review-${k}`, title: `Review ${k}`, content: 'Body', set_id: `id-${sets[k].set_number}`, published_at: '2026-12-20', updated_at: '2026-12-20', verdict: 'Buy', sets: { name: sets[k].name }, set_number: sets[k].set_number }));
  const guides = [1, 2].map((k) => ({ slug: `guide-${k}`, title: `Guide ${k}`, content: 'Body', excerpt: 'x', category: 'Buying', published_at: '2026-12-20', updated_at: '2026-12-20', read_time_minutes: 4, featured_image_url: null }));
  G.db.news_articles = news;
  G.db.reviews = reviews;
  G.db.guides = guides;
  return { sets, priced };
}

/** Counts the distinct sets a rendered page links to (set card links: /sets/<number>-<slug>). */
function setsShown(html: string): number {
  const found = new Set<string>();
  for (const m of html.matchAll(/href="\/sets\/(\d{5})-/g)) found.add(m[1]);
  return found.size;
}

type Addr = { label: string; module: string; params?: Record<string, string>; search?: Record<string, string>; expect?: () => number | null; kind?: 'sets' | 'figures' };

/** The expected counts come from the test data only. */
function addresses(data: { sets: any[]; priced: any[] }): Addr[] {
  const sets = data.sets;
  const priced = data.priced;
  const bestOf = (s: any) => Math.min(Math.round(s.lego_mrp_inr * 0.9), Math.round(s.lego_mrp_inr * 0.85));
  const enabledBest = (min: number, max: number) => priced.filter((s) => bestOf(s) >= min && bestOf(s) <= max).length;
  const list: Addr[] = [];
  const pricedSets = priced.slice(0, 5);
  const unpricedSets = sets.filter((s) => !priced.includes(s)).slice(0, 5);
  for (const s of pricedSets) list.push({ label: `set priced ${s.set_number}`, module: 'src/app/sets/[slug]/page.tsx', params: { slug: canonicalSetSlug(s.set_number, s.name) } });
  for (const s of unpricedSets) list.push({ label: `set unpriced ${s.set_number}`, module: 'src/app/sets/[slug]/page.tsx', params: { slug: canonicalSetSlug(s.set_number, s.name) } });
  for (let k = 1; k <= 3; k++) list.push({ label: `news ${k}`, module: 'src/app/news/[slug]/page.tsx', params: { slug: `news-${k}` } });
  for (let k = 1; k <= 3; k++) list.push({ label: `review ${k}`, module: 'src/app/reviews/[slug]/page.tsx', params: { slug: `review-${k}` } });
  for (let k = 1; k <= 2; k++) list.push({ label: `guide ${k}`, module: 'src/app/guides/[slug]/page.tsx', params: { slug: `guide-${k}` } });
  list.push({ label: 'theme page', module: 'src/app/themes/[theme]/page.tsx', params: { theme: 'technic' } });
  list.push({ label: '/sets', module: 'src/app/sets/page.tsx', params: {}, search: {} });

  // The pages that show sets, each with a count from the test data.
  list.push({ label: 'budget 1000-5000', module: 'src/app/lab/budget-calculator/page.tsx', search: { min: '1000', max: '5000' }, expect: () => enabledBest(1000, 5000) });
  list.push({ label: 'budget 5000-15000', module: 'src/app/lab/budget-calculator/page.tsx', search: { min: '5000', max: '15000' }, expect: () => enabledBest(5000, 15000) });
  list.push({ label: 'compare no filter', module: 'src/app/compare/page.tsx', search: {}, expect: () => Math.min(24, N) });
  list.push({ label: 'compare text castle', module: 'src/app/compare/page.tsx', search: { q: 'castle' }, expect: () => Math.min(24, sets.filter((s) => s.name.toLowerCase().includes('castle') || s.theme.toLowerCase().includes('castle') || s.set_number.includes('castle')).length) });
  list.push({ label: 'compare theme', module: 'src/app/compare/page.tsx', search: { theme: THEME_NAMES[0] }, expect: () => Math.min(24, sets.filter((s) => s.theme.toLowerCase().includes(THEME_NAMES[0].toLowerCase())).length) });
  list.push({ label: 'compare price 1000-5000', module: 'src/app/compare/page.tsx', search: { price: '₹1,000–₹5,000' }, expect: () => Math.min(24, enabledBest(1000, 5000)) });
  list.push({ label: 'deals', module: 'src/app/deals/page.tsx', params: {}, expect: () => priced.filter((_, k) => k % 4 === 0).length, kind: 'sets' });
  list.push({ label: 'lab deals', module: 'src/app/lab/deals/page.tsx', params: {}, expect: () => priced.filter((_, k) => k % 4 === 0).length, kind: 'sets' });
  list.push({ label: 'retiring soon', module: 'src/app/lab/retiring-soon/page.tsx', params: {}, expect: () => retiringIdx.size, kind: 'sets' });
  const seriesCount = () => new Set(G.db.cmf_figures.map((f) => f.series_set_number)).size;
  list.push({ label: 'minifig page', module: 'src/app/minifig-hq/page.tsx', params: {}, kind: 'figures', expect: seriesCount });
  list.push({ label: 'CMF tracker', module: 'src/app/lab/cmf-tracker/page.tsx', params: {}, kind: 'figures', expect: seriesCount });
  return list;
}

type Row = { label: string; requests: number; bytes: number; ms: number; ok: boolean; error?: string; names: string[]; shown?: number; expected?: number | null; match?: boolean };

async function openOnce(list: Addr[]): Promise<Row[]> {
  const rows: Row[] = [];
  for (const a of list) {
    const mod = await import(/* @vite-ignore */ `../${a.module}`);
    G.counters.requests = 0; G.counters.bytes = 0; G.counters.names = [];
    const t0 = performance.now();
    let ok = true; let error: string | undefined; let shown: number | undefined;
    try {
      const props: any = { params: Promise.resolve(a.params ?? {}), searchParams: Promise.resolve(a.search ?? {}) };
      const out = await mod.default(props);
      const html = renderToStaticMarkup(out);
      // The figure pages state their series count in the header ("N series · M figures"); that is the count shown.
      if (a.kind === 'figures') { const m = html.match(/(\d+)\s+series\s*·/); shown = m ? +m[1] : -1; }
      else shown = setsShown(html);
    } catch (e) { ok = false; error = (e as Error).message.slice(0, 160); }
    const row: Row = { label: a.label, requests: G.counters.requests, bytes: G.counters.bytes, ms: Math.round(performance.now() - t0), ok, error, names: [...G.counters.names] };
    if (shown !== undefined) row.shown = shown;
    if (a.expect) { row.expected = a.expect(); row.match = row.expected === row.shown; }
    rows.push(row);
  }
  return rows;
}

describe('traffic: 26,670 sets, 1,000-row cap, pages open twice and show the right sets', () => {
  it('the second opening (a new Worker, empty memory) makes 0 database requests', { timeout: 120_000 }, async () => {
    const data = seed();
    const list = addresses(data);
    vi.resetModules();
    const first = await openOnce(list);
    const kvAfterFirst = { writes: G.kvStats.writes, bytesWritten: G.kvStats.bytesWritten };
    vi.resetModules(); // a new Worker: empty memory; the shared copies are kept
    const second = await openOnce(list);
    const report = {
      sets: N, priced: PRICED, addresses: list.length, rowCap: 1000,
      first, second,
      totals: {
        firstRequests: first.reduce((s, r) => s + r.requests, 0),
        firstBytes: first.reduce((s, r) => s + r.bytes, 0),
        secondRequests: second.reduce((s, r) => s + r.requests, 0),
        secondBytes: second.reduce((s, r) => s + r.bytes, 0),
        kvWritesFirst: kvAfterFirst.writes,
        kvBytesWrittenFirst: kvAfterFirst.bytesWritten,
        kvReadsTotal: G.kvStats.reads,
        kvWritesTotal: G.kvStats.writes,
        kvBytesWrittenTotal: G.kvStats.bytesWritten,
        kvEntries: G.kv.size,
      },
    };
    if (process.env.MEASURE_OUT) writeFileSync(process.env.MEASURE_OUT, JSON.stringify(report, null, 2));
    expect(first.every((r) => r.ok), JSON.stringify(first.filter((r) => !r.ok))).toBe(true);
    expect(second.every((r) => r.ok), JSON.stringify(second.filter((r) => !r.ok))).toBe(true);
    expect(report.totals.secondRequests).toBe(0);
    for (const r of first) if (r.expected !== undefined) expect(r.match, `${r.label}: shown ${r.shown}, expected ${r.expected}`).toBe(true);
  });
});
