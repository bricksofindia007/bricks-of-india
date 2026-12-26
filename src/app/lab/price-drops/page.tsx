import { keepEnabled } from '@/lib/store-filter';
import { cachedValue, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { readStorePriceRows } from '@/lib/price-index';
import { visitorPictureSrcs } from '@/lib/visitor-pictures';
import { requireEnabledStoreIds } from '@/lib/stores';
import Link from 'next/link';
import type { Metadata } from 'next';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { buildMetadata } from '@/lib/metadata';
import type { CSSProperties } from 'react';
import { createServerClient } from '@/lib/supabase';
import { slugify } from '@/lib/utils';
import { baselinePrices, type HistRow } from '@/lib/price-baseline';
import { getStores, storeLabels } from '@/lib/stores';
import { abhinav12Price } from '@/lib/abhinav12';
import { shownTheme } from '@/lib/theme-display';
import { SetFilterBar } from '@/components/sets/SetFilterBar';
import { SETS_PRICE_BANDS } from '@/lib/price-bands';

export const metadata: Metadata = buildMetadata({
  title: 'LEGO Price Drops in India — The Lab',
  description: 'LEGO price drops across Indian stores — Toycra and LEGO.in. Sorted by biggest drop.',
  path: '/lab/price-drops',
});


function fmtInr(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}
interface DropRow {
  set_id:    string;
  store_id:  string;
  old_price: number;
  new_price: number;
  drop_inr:  number;
  drop_pct:  number;
  scraped_at: string;
  compare_at: number | null;
  name:      string;
  theme:     string | null;
  image_url: string | null;
}

interface Props {
  searchParams: Promise<{ store?: string; theme?: string; pct?: string; price?: string }>;
}

// Real bug, found in a Netlify credit-usage audit (2026-08-14): this fetch
// + computation (all store_prices, all 30-day price_history, every drop
// across the whole catalogue) ran unconditionally on every request --
// store/theme/pct only ever filtered the already-fully-computed result in
// memory, so every request paid the full cost regardless of which (if any)
// filter was active.
//
// Cached here, decoupled from searchParams entirely -- the cache key is
// fixed, not derived from any filter, since the underlying computation
// never depended on them in the first place.
//
// Revalidate window matches the REAL data cadence, checked directly, not
// copied from /deals's 6h by assumption: store_prices and price_history --
// the only two tables this page reads -- are both written exclusively by
// scripts/scrape-now.mjs ("upserts store_prices and appends to
// price_history", per that script's own docstring), run every 6 hours via
// scrape-prices.yml's cron (`0 */6 * * *`). The separate daily
// snapshot-prices.yml writes to price_snapshots, a table this page never
// reads -- irrelevant to this cache. 6h landing on the same number as
// /deals is a real coincidence, not a copy.
async function computePriceDrops(): Promise<{ allRows: DropRow[]; allThemes: string[] }> {
    const supabase = createServerClient();
    const enabled = await requireEnabledStoreIds();
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const PAGE  = 1000;

    // ── 1. Current prices: the shared price list. A read error throws (nothing partial is stored).
    const currentMap = new Map<string, { price: number; scraped_at: string; compare_at: number | null }>();
    const currentRows = (await readStorePriceRows()).filter((r) => r.price_inr != null);
    for (const r of keepEnabled(currentRows as { set_id: string; store_id: string; price_inr: number; scraped_at: string; compare_at_price_inr: number | null }[], enabled)) {
      currentMap.set(`${r.set_id}:${r.store_id}`, { price: r.price_inr, scraped_at: r.scraped_at, compare_at: r.compare_at_price_inr });
    }

    // ── 2. Baseline = price at the window start (#383) ─────────────────────────
    // price_history is change-only since FP5.7, so the price 30 days ago is
    // the LATEST row at or before `since`; the oldest row inside the window
    // would be the first change (e.g. the already-dropped price). See
    // src/lib/price-baseline.ts. Pre-window rows are compacted change points
    // (~3.6k on 27 Sep), newest first; in-window rows oldest first as the
    // fallback for listings first seen inside the window.
    const preWindow: HistRow[] = [];
    for (let page = 0; page < 20; page++) {
      const { data, error } = await supabase
        .from('price_history')
        .select('set_id, store_id, price_inr, recorded_at')
        .lte('recorded_at', since)
        .order('recorded_at', { ascending: false })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw new Error(error.message); // an error is an error, never a partial list
      if (!data || data.length === 0) break;
      preWindow.push(...keepEnabled(data as HistRow[], enabled));
      if (data.length < PAGE) break;
    }
    const inWindow: HistRow[] = [];
    for (let page = 0; page < 20; page++) {
      const { data, error } = await supabase
        .from('price_history')
        .select('set_id, store_id, price_inr, recorded_at')
        .gt('recorded_at', since)
        .order('recorded_at', { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (error) throw new Error(error.message); // an error is an error, never a partial list
      if (!data || data.length === 0) break;
      inWindow.push(...keepEnabled(data as HistRow[], enabled));
      if (data.length < PAGE) break;
    }
    const baselineMap = baselinePrices(preWindow, inWindow);

    // ── 3. Compute drops ──────────────────────────────────────────────────────────
    type RawDrop = { set_id: string; store_id: string; old_price: number; new_price: number; drop_inr: number; drop_pct: number; scraped_at: string; compare_at: number | null };
    const rawDrops: RawDrop[] = [];

    for (const [key, cur] of Array.from(currentMap.entries())) {
      const baseline = baselineMap.get(key);
      if (!baseline) continue;
      if (cur.price >= baseline) continue;
      const drop_inr = baseline - cur.price;
      const drop_pct = (drop_inr / baseline) * 100;
      if (drop_inr < 200 && drop_pct < 5) continue;
      const [set_id, store_id] = key.split(':');
      rawDrops.push({ set_id, store_id, old_price: baseline, new_price: cur.price, drop_inr, drop_pct, scraped_at: cur.scraped_at, compare_at: cur.compare_at });
    }

    // ── 4. Fetch set metadata for matched set_ids ─────────────────────────────────
    const setIds = Array.from(new Set(rawDrops.map(d => d.set_id)));
    const setsMap = new Map<string, { name: string; theme: string | null; image_url: string | null }>();
    for (let i = 0; i < setIds.length; i += 150) {
      const { data, error } = await supabase
        .from('sets')
        .select('set_number, name, theme, image_url')
        .in('set_number', setIds.slice(i, i + 150));
      if (error) throw new Error(error.message); 
      for (const s of (data ?? []) as { set_number: string; name: string; theme: string | null; image_url: string | null }[]) {
        setsMap.set(s.set_number, { name: s.name, theme: s.theme, image_url: s.image_url });
      }
    }

    // ── 5. Build full rows ────────────────────────────────────────────────────────
    const allRows: DropRow[] = rawDrops
      .map(d => {
        const set = setsMap.get(d.set_id);
        if (!set) return null;
        return { ...d, name: set.name, theme: set.theme, image_url: set.image_url };
      })
      .filter((r): r is DropRow => r !== null);

    // Unique themes for filter (before applying theme filter)
    const allThemes = Array.from(new Set(allRows.map(r => r.theme).filter((t): t is string => !!t))).sort();

    return { allRows, allThemes };
}

// the computed drops are one shared copy of 4 h (LIST_CLOCKS.priceDrops, the 48-hour bound on a shown price).
const getPriceDropsData = () => cachedValue('price-drops', LIST_CLOCKS.priceDrops, async () => ({ value: await computePriceDrops(), storable: true }));

export default async function PriceDropsPage(props: Props) {
  // FP5.1: store names come from the retailer registry (src/lib/stores.ts).
  const stores = await getStores();
  const STORE_LABELS = storeLabels(stores);
  const STORE_IDS = stores.map((s) => s.id);
  const searchParams = await props.searchParams;
  const storeFilter  = searchParams.store  || '';
  const themeFilter  = searchParams.theme  || '';
  const pctFilter    = parseInt(searchParams.pct || '0', 10);
  const priceKey     = searchParams.price && Object.prototype.hasOwnProperty.call(SETS_PRICE_BANDS, searchParams.price) ? searchParams.price : '';
  const priceBand    = priceKey ? SETS_PRICE_BANDS[priceKey] : null;

  const { allRows: cachedRows, allThemes } = await getPriceDropsData();
  let allRows = cachedRows;

  // Apply filters
  if (storeFilter) allRows = allRows.filter(r => r.store_id === storeFilter);
  if (themeFilter) allRows = allRows.filter(r => r.theme === themeFilter);
  if (pctFilter)   allRows = allRows.filter(r => r.drop_pct >= pctFilter);
  if (priceBand)   allRows = allRows.filter(r => r.new_price >= priceBand.min && r.new_price <= priceBand.max);

  // Sort: biggest ₹ drop first
  allRows = [...allRows].sort((a, b) => b.drop_inr - a.drop_inr); // a copy: the cached rows are shared between requests

  const hasFilters = !!(storeFilter || themeFilter || pctFilter || priceKey);
  const keep = { ...(storeFilter ? { store: storeFilter } : {}), ...(pctFilter ? { pct: String(pctFilter) } : {}) };
  const keepQuery = new URLSearchParams(keep).toString();

  const selectStyle: CSSProperties = {
    padding: '6px 10px', borderRadius: 8, border: '1px solid #E4E7EB',
    fontSize: '0.875rem', color: 'var(--boi-text)', background: '#fff',
    fontFamily: 'inherit', cursor: 'pointer',
  };

  return (
    <div style={{ background: '#fff', minHeight: '100vh', fontFamily: 'var(--font-inter), sans-serif', color: 'var(--boi-text)' }}>

      {/* ── Header ── */}
      <div style={{ padding: '20px 28px 0', borderLeft: '4px solid #F7A800', margin: '8px 24px 0' }}>
        <Link href="/lab" style={{ color: 'var(--boi-blue)', fontSize: '0.875rem', fontWeight: 600, textDecoration: 'none' }}>
          ← The Lab
        </Link>
        <h1 style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.75rem', color: 'var(--boi-text)', margin: '4px 0 2px' }}>
          Price Drop Board
        </h1>
        <p style={{ color: 'var(--boi-text-secondary)', fontSize: '0.875rem', margin: '0 0 2px' }}>
          {allRows.length} price drop{allRows.length !== 1 ? 's' : ''} in the last 30 days
          {hasFilters ? ' (filtered)' : ' — min ₹200 or 5%'}
        </p>
        <p style={{ color: '#CBD5E0', fontSize: '0.875rem', margin: 0 }}>
          Toycra · LEGO.in · Sorted by biggest ₹ drop
        </p>
      </div>

      {/* ── Filters: the shared bar (Theme, Price), then the page's own Store and drop boxes ── */}
      <div style={{ padding: '16px 24px 0' }}>
        <SetFilterBar
          state={{ theme: themeFilter, sort: 'none', price: priceKey, instock: false }}
          themeOptions={allThemes.map((t) => ({ value: t, label: t }))}
          sortOptions={[]}
          defaultSort="none"
          priceOptions={Object.entries(SETS_PRICE_BANDS).map(([k, v]) => ({ value: k, label: v.label }))}
          hideSort
          submitTo="/lab/price-drops"
          clearTo={keepQuery ? `/lab/price-drops?${keepQuery}` : '/lab/price-drops'}
          hidden={keep}
        />
      </div>
      <form method="get" style={{ display: 'flex', gap: 10, padding: '0 24px 16px', flexWrap: 'wrap', alignItems: 'center' }}>
        {themeFilter && <input type="hidden" name="theme" value={themeFilter} />}
        {priceKey && <input type="hidden" name="price" value={priceKey} />}
        <select name="store" defaultValue={storeFilter} style={selectStyle}>
          <option value="">All Stores</option>
          {STORE_IDS.map(s => (
            <option key={s} value={s}>{STORE_LABELS[s]}</option>
          ))}
        </select>

        <select name="pct" defaultValue={String(pctFilter)} style={selectStyle}>
          <option value="0">Any % drop</option>
          <option value="10">10%+ drop</option>
          <option value="20">20%+ drop</option>
          <option value="30">30%+ drop</option>
        </select>

        <button
          type="submit"
          style={{ padding: '7px 16px', background: '#F7A800', color: '#0F2D6B', border: 'none', borderRadius: 8, fontSize: '0.875rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
        >
          Filter
        </button>
        {hasFilters && (
          <Link href="/lab/price-drops" style={{ fontSize: '0.875rem', color: '#9AA5B4', textDecoration: 'none' }}>
            Clear filters
          </Link>
        )}
      </form>

      {/* ── Grid ── */}
      <div style={{ padding: '0 24px 48px' }}>
        {allRows.length === 0 ? (
          <div style={{ padding: '60px 0', textAlign: 'center', color: '#9AA5B4' }}>
            <div style={{ fontSize: '2.75rem', marginBottom: 12 }}>📉</div>
            <p style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 6px', color: 'var(--boi-text)' }}>
              No price drops in the last 30 days
            </p>
            <p style={{ fontSize: '0.875rem', margin: 0 }}>
              {hasFilters ? 'Try clearing your filters.' : 'Check back soon.'}
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 14 }}>
            {allRows.map(r => {
              const slug      = `${r.set_id}-${slugify(r.name)}`;
              const storeName = STORE_LABELS[r.store_id] ?? r.store_id;
              // ABHINAV12 only on full-price Toycra listings (src/lib/abhinav12.ts).
              const discounted = abhinav12Price({ store_id: r.store_id, price_inr: r.new_price, compare_at_price_inr: r.compare_at });

              return (
                <div key={`${r.set_id}:${r.store_id}`} style={{
                  border: '1px solid rgba(0,0,0,0.08)', borderRadius: 12, overflow: 'hidden',
                  background: '#fff', display: 'flex', flexDirection: 'column',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
                }}>
                  {/* Saffron drop stripe */}
                  <div style={{ height: 3, background: '#F7A800' }} />

                  {/* Image */}
                  <div style={{ background: '#F8F9FA', display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 110 }}>
                    {visitorPictureSrcs([r.image_url])[0]
                      ? <img src={visitorPictureSrcs([r.image_url])[0]!} alt={r.name} style={{ maxHeight: 90, maxWidth: '90%', objectFit: 'contain' }} />
                      : <span style={{ fontSize: '2rem' }}>🧱</span>
                    }
                  </div>

                  {/* Body */}
                  <div style={{ padding: '10px 12px 12px', flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div>
                      <Link
                        href={`/sets/${slug}`}
                        style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--boi-text)', textDecoration: 'none', lineHeight: 1.3, display: 'block' }}
                      >
                        {r.name}
                      </Link>
                      <div style={{ fontSize: '0.875rem', color: '#9AA5B4', marginTop: 2 }}>
                        #{r.set_id}{shownTheme(r.theme) ? ` · ${shownTheme(r.theme)}` : ''}
                      </div>
                    </div>

                    {/* Store badge */}
                    <div style={{ display: 'inline-flex', alignItems: 'center', background: '#EEF2FF', borderRadius: 6, padding: '1px 7px', alignSelf: 'flex-start' }}>
                      <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>{storeName}</span>
                    </div>

                    {/* Price: old → new + drop badge */}
                    <div style={{ marginTop: 2 }}>
                      <div style={{ fontSize: '0.875rem', color: '#9AA5B4', textDecoration: 'line-through' }}>
                        {fmtInr(r.old_price)}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.25rem', color: 'var(--color-primary-dark)', lineHeight: 1 }}>
                          {fmtInr(r.new_price)}
                        </span>
                        <span style={{ fontSize: '0.875rem', fontWeight: 700, color: '#16a34a', background: '#DCFCE7', padding: '1px 6px', borderRadius: 6, whiteSpace: 'nowrap' }}>
                          -{fmtInr(r.drop_inr)} ({r.drop_pct.toFixed(0)}% off)
                        </span>
                      </div>
                      {discounted && (
                        <div style={{ fontSize: '0.875rem', color: '#16a34a', fontWeight: 700 }}>
                          {fmtInr(discounted)} with ABHINAV12
                        </div>
                      )}
                    </div>

                    <Link
                      href={`/sets/${slug}`}
                      style={{
                        marginTop: 'auto', display: 'block', textAlign: 'center',
                        background: 'var(--color-primary-dark)', color: '#fff',
                        fontWeight: 700, fontSize: '0.875rem',
                        padding: '7px 12px', borderRadius: 8, textDecoration: 'none',
                        boxShadow: '0 2px 0 rgba(0,0,0,0.18)',
                      }}
                    >
                      View Set →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
