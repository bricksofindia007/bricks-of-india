// Item 10 of amendment 27 (24 Dec 2026): a counting stand-in for the database and the key-value store. Twenty addresses are opened
// twice. The second opening is a new Worker: the module state (memory) is cleared, the shared copies (key-value store) are kept.
// The second opening must make 0 database requests. Requests, bytes and time per page are written to MEASURE_OUT when it is set.
import { describe, it, expect, vi } from 'vitest';
import { writeFileSync } from 'node:fs';

const G = vi.hoisted(() => {
  const db: Record<string, any[]> = {};
  const counters = { requests: 0, bytes: 0, names: [] as string[] };
  const kv = new Map<string, string>();
  const kvStats = { reads: 0, writes: 0, deletes: 0, bytesWritten: 0 };
  const kvPuts: string[] = [];

  const count = (value: unknown, name: string) => { counters.requests += 1; counters.names.push(name); counters.bytes += JSON.stringify(value ?? null).length; };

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
    const st: any = { filters: [] as any[], order: null as null | { col: string; asc: boolean }, range: null as null | [number, number], single: false, maybe: false, limit: null as number | null };
    const b: any = {
      select: () => b,
      eq: (col: string, v: any) => { st.filters.push({ op: 'eq', col, v }); return b; },
      neq: (col: string, v: any) => { st.filters.push({ op: 'neq', col, v }); return b; },
      in: (col: string, v: any[]) => { st.filters.push({ op: 'in', col, v }); return b; },
      gte: (col: string, v: any) => { st.filters.push({ op: 'gte', col, v }); return b; },
      lte: (col: string, v: any) => { st.filters.push({ op: 'lte', col, v }); return b; },
      gt: (col: string, v: any) => { st.filters.push({ op: 'gt', col, v }); return b; },
      lt: (col: string, v: any) => { st.filters.push({ op: 'lt', col, v }); return b; },
      is: (col: string, v: any) => { st.filters.push({ op: 'is', col, v }); return b; },
      ilike: (col: string, v: any) => { st.filters.push({ op: 'ilike', col, v: v.replace(/%/g, '') }); return b; },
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
          if (st.order) { const { col, asc } = st.order; rows = [...rows].sort((a, c) => (a[col] < c[col] ? -1 : a[col] > c[col] ? 1 : 0) * (asc ? 1 : -1)); }
          if (st.range) rows = rows.slice(st.range[0], st.range[1] + 1);
          if (st.limit != null) rows = rows.slice(0, st.limit);
          let out: { data: any; error: any; count?: number };
          if (st.single || st.maybe) {
            const one = rows[0] ?? null;
            out = one || st.maybe ? { data: one, error: null } : { data: null, error: { message: 'no rows', code: 'PGRST116' } };
          } else out = { data: rows, error: null, count: rows.length };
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
          const prices = (db.store_prices ?? []).filter((p) => p.set_id === set.set_number);
          const summary = (db.set_price_summary ?? []).find((s) => s.set_id === set.set_number) ?? null;
          data = { set, related: [], coverage: { news: [], guides: [], reviews: [] }, store_prices: prices, summary, related_prices: [], related_summaries: [] };
        }
      } else if (fn === 'get_distinct_themes') {
        data = [...new Set((db.sets ?? []).map((s) => s.theme))].map((theme) => ({ theme }));
      } else if (fn === 'get_price_history') data = [];
      else if (fn === 'get_set_prices') data = (db.store_prices ?? []).filter((p) => p.set_id === args.p_set_number);
      else if (fn === 'get_price_summary_for_set') data = (db.set_price_summary ?? []).find((s) => s.set_id === args.p_set_number) ?? null;
      count(data, 'rpc:' + fn);
      return { data, error: null };
    };
    return { then: (resolve: (v: unknown) => void) => resolve(exec()) };
  }

  const client = { from: (table: string) => builder(table), rpc };
  const kvFake = {
    get: async (key: string, _type?: string) => { kvStats.reads += 1; const v = kv.get(key); return v === undefined ? null : JSON.parse(v); },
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
// The site's KV binding: the exported lookup (shared copies) and the Cloudflare context the list cache reads. Both are the one stand-in.
vi.mock('@/lib/kv-list-cache', async (importOriginal) => ({ ...(await importOriginal<object>()), siteKv: async () => G.kvFake }));
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: async () => ({ env: { BOI_SNAPSHOTS: G.kvFake } }) }));

import { THEMES } from '../src/lib/brand';
import { canonicalSetSlug } from '../src/lib/set-identity';

// The data: 60 sets, two thirds priced in two stores, one theme that the theme page uses, three news, three reviews, two guides.
function seed() {
  const sets = Array.from({ length: 60 }, (_, i) => {
    const n = String(10000 + i);
    return { id: `id-${n}`, set_number: n, name: `Set ${i} ${i % 2 ? 'Castle' : 'Space'}`, theme: i % 2 ? THEMES[0].name : 'City', subtheme: null, year: 2020 + (i % 6), pieces: 100 + i, image_url: null, age_range: null, lego_mrp_inr: 1000 + i * 10, mrp_verified: true, minifigs: null, description: null, created_at: '2026-12-01', updated_at: '2026-12-20', is_retiring_soon: i % 7 === 0, retirement_date: i % 7 === 0 ? '2026-12-31' : null };
  });
  const priced = sets.filter((_, i) => i % 3 !== 0);
  const storePrices = priced.flatMap((s, i) => ['mybrickhouse', 'toycra'].map((store, k) => ({
    id: `sp-${s.set_number}-${k}`, set_id: s.set_number, store_id: store, price_inr: s.lego_mrp_inr - 100 - k * 50, compare_at_price_inr: null,
    in_stock: true, product_url: `https://example.com/${s.set_number}/${store}`, scraped_at: new Date(Date.now() - 3600_000).toISOString(),
  })));
  const summaries = priced.map((s, i) => ({ set_id: s.set_number, anchor_mrp_inr: s.lego_mrp_inr, anchor_source: 'catalogue', best_price_inr: s.lego_mrp_inr - 150, best_store_ids: ['mybrickhouse'], best_scraped_at: new Date(Date.now() - 3600_000).toISOString(), in_stock_store_count: 2, discount_pct: 10 + (i % 5), deal_tier: i % 5 === 0 ? 'deal' : null }));
  G.db.sets = sets;
  G.db.store_prices = storePrices;
  G.db.set_price_summary = summaries;
  G.db.stores = [{ id: 'mybrickhouse', display_enabled: true, name: 'MyBrickHouse' }, { id: 'toycra', display_enabled: true, name: 'ToyCra' }];
  const news = [1, 2, 3].map((k) => ({ slug: `news-${k}`, title: `News ${k}`, excerpt: 'x', content: `Read more about [set](/sets/${sets[k].set_number}-x).`, published_at: '2026-12-20', set_number: sets[k].set_number, category: 'News', hero_image: null, author_slug: null, updated_at: '2026-12-20' }));
  const reviews = [1, 2, 3].map((k) => ({ slug: `review-${k}`, title: `Review ${k}`, content: 'Body', set_id: `id-${sets[k].set_number}`, published_at: '2026-12-20', updated_at: '2026-12-20', verdict: 'Buy', sets: { name: sets[k].name }, set_number: sets[k].set_number }));
  const guides = [1, 2].map((k) => ({ slug: `guide-${k}`, title: `Guide ${k}`, content: 'Body', excerpt: 'x', category: 'Buying', published_at: '2026-12-20', updated_at: '2026-12-20', read_time_minutes: 4, featured_image_url: null }));
  G.db.news_articles = news;
  G.db.reviews = reviews;
  G.db.guides = guides;
}

// The addresses: 5 set pages with prices, 5 without, 3 news, 3 reviews, 2 guides, a theme page, /sets.
async function addresses() {
  const sets = G.db.sets as { set_number: string; name: string }[];
  const priced = sets.filter((_, i) => i % 3 !== 0).slice(0, 5);
  const unpriced = sets.filter((_, i) => i % 3 === 0).slice(0, 5);
  const list: { label: string; module: string; params: Record<string, string>; search?: Record<string, string> }[] = [];
  for (const s of priced) list.push({ label: `set priced ${s.set_number}`, module: 'src/app/sets/[slug]/page.tsx', params: { slug: canonicalSetSlug(s.set_number, s.name) } });
  for (const s of unpriced) list.push({ label: `set unpriced ${s.set_number}`, module: 'src/app/sets/[slug]/page.tsx', params: { slug: canonicalSetSlug(s.set_number, s.name) } });
  for (let k = 1; k <= 3; k++) list.push({ label: `news ${k}`, module: 'src/app/news/[slug]/page.tsx', params: { slug: `news-${k}` } });
  for (let k = 1; k <= 3; k++) list.push({ label: `review ${k}`, module: 'src/app/reviews/[slug]/page.tsx', params: { slug: `review-${k}` } });
  for (let k = 1; k <= 2; k++) list.push({ label: `guide ${k}`, module: 'src/app/guides/[slug]/page.tsx', params: { slug: `guide-${k}` } });
  list.push({ label: 'theme page', module: 'src/app/themes/[theme]/page.tsx', params: { theme: THEMES[0].slug } });
  list.push({ label: '/sets', module: 'src/app/sets/page.tsx', params: {}, search: {} });
  return list;
}

async function openOnce(list: Awaited<ReturnType<typeof addresses>>) {
  const rows: { label: string; requests: number; bytes: number; ms: number; ok: boolean; error?: string }[] = [];
  for (const a of list) {
    const mod = await import(/* @vite-ignore */ `../${a.module}`);
    G.counters.requests = 0; G.counters.bytes = 0; G.counters.names = [];
    const t0 = performance.now();
    let ok = true; let error: string | undefined;
    try {
      await mod.default({ params: Promise.resolve(a.params), searchParams: Promise.resolve(a.search ?? {}) });
    } catch (e) { ok = false; error = (e as Error).message.slice(0, 120); }
    rows.push({ label: a.label, requests: G.counters.requests, bytes: G.counters.bytes, ms: Math.round(performance.now() - t0), ok, error, names: [...G.counters.names] } as any);
  }
  return rows;
}

describe('traffic: 20 addresses twice, the second as a new Worker', () => {
  it('the second opening makes 0 database requests', async () => {
    seed();
    const list = await addresses();
    vi.resetModules();
    const first = await openOnce(list);
    const kvAfterFirst = { writes: G.kvStats.writes, bytesWritten: G.kvStats.bytesWritten };
    vi.resetModules(); // a new Worker: empty memory, the shared copies are kept
    const second = await openOnce(list);
    const report = {
      addresses: list.length,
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
        kvKeys: [...G.kv.keys()].map((k) => k.slice(0, 60)),
        kvPuts: G.kvPuts,
      },
    };
    if (process.env.MEASURE_OUT) writeFileSync(process.env.MEASURE_OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report.totals));
    expect(report.totals.secondRequests).toBe(0);
  });
});
